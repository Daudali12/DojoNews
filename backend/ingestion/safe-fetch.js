const dns = require("node:dns").promises;
const net = require("node:net");
const { Agent, fetch: undiciFetch } = require("undici");

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function isPublicIpv4(address) {
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => part < 0 || part > 255)) {
    return false;
  }
  const [a, b, c] = octets;
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isPublicIp(address) {
  const family = net.isIP(address);
  if (family === 4) {
    return isPublicIpv4(address);
  }
  if (family !== 6) {
    return false;
  }

  const normalized = address.toLowerCase().split("%")[0];
  if (normalized.startsWith("::ffff:")) {
    const mappedIpv4 = normalized.slice(7);
    return net.isIP(mappedIpv4) === 4 && isPublicIpv4(mappedIpv4);
  }

  const firstGroup = Number.parseInt(normalized.split(":")[0] || "0", 16);
  return (
    (firstGroup & 0xe000) === 0x2000 &&
    !normalized.startsWith("2001:0:") &&
    !normalized.startsWith("2001:10:") &&
    !normalized.startsWith("2001:db8:") &&
    !normalized.startsWith("2002:") &&
    !normalized.startsWith("3fff:")
  );
}

function normalizeHostname(hostname) {
  return hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
}

async function resolvePublicAddress(hostname, lookup = dns.lookup) {
  const normalized = normalizeHostname(hostname);
  if (
    !normalized ||
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local")
  ) {
    throw new Error("Source host is not publicly routable.");
  }

  const literalFamily = net.isIP(normalized);
  const addresses = literalFamily
    ? [{ address: normalized, family: literalFamily }]
    : await lookup(normalized, { all: true, verbatim: true });

  if (!addresses.length || addresses.some(({ address }) => !isPublicIp(address))) {
    throw new Error("Source host resolves to a private or reserved address.");
  }

  return addresses[0];
}

function validateSourceUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Source URL is invalid.");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error("Source URL must use public HTTP(S) without credentials or custom ports.");
  }

  return url;
}

async function readBoundedBody(response, maxBytes) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel();
    throw new Error("Source response exceeded the size limit.");
  }

  const reader = response.body && response.body.getReader();
  if (!reader) {
    return "";
  }

  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw new Error("Source response exceeded the size limit.");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function safeFetchText(
  input,
  {
    maxBytes = 2 * 1024 * 1024,
    timeoutMs = 8000,
    maxRedirects = 5,
    lookup = dns.lookup,
    fetchImpl = undiciFetch,
  } = {}
) {
  let currentUrl = validateSourceUrl(input);

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const resolved = await resolvePublicAddress(currentUrl.hostname, lookup);
    const agent = new Agent({
      connect: {
        timeout: Math.max(10000, timeoutMs),
        lookup(hostname, options, callback) {
          if (normalizeHostname(hostname) !== normalizeHostname(currentUrl.hostname)) {
            callback(new Error("Unexpected source hostname."));
            return;
          }
          if (options && options.all) {
            callback(null, [resolved]);
            return;
          }
          callback(null, resolved.address, resolved.family);
        },
      },
    });

    let response;
    try {
      response = await fetchImpl(currentUrl, {
        dispatcher: agent,
        headers: {
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html;q=0.9, */*;q=0.1",
          "User-Agent": "DojoNewsIngestion/1.0",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location || redirectCount === maxRedirects) {
          throw new Error("Source redirect limit exceeded.");
        }
        currentUrl = validateSourceUrl(new URL(location, currentUrl).toString());
        continue;
      }

      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Source returned HTTP ${response.status}.`);
      }

      const contentType = response.headers.get("content-type") || "";
      if (!/^(text\/|application\/(rss\+xml|atom\+xml|xml|json)|application\/[^;]+\+xml)/i.test(contentType)) {
        await response.body?.cancel();
        throw new Error("Source returned an unsupported content type.");
      }

      return {
        body: await readBoundedBody(response, maxBytes),
        contentType,
        url: currentUrl.toString(),
      };
    } finally {
      await agent.close();
    }
  }

  throw new Error("Source redirect limit exceeded.");
}

module.exports = {
  isPublicIp,
  resolvePublicAddress,
  safeFetchText,
  validateSourceUrl,
};
