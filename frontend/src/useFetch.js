import { useEffect, useState } from "react";
import { apiFetch } from "./api";

const useFetch = (url) => {
  const [data, setData] = useState(null);
  const [isPending, setIsPending] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const abortCont = new AbortController();
    setData(null);
    setIsPending(true);
    setError(null);
    apiFetch(url, { signal: abortCont.signal })
      .then(async (res) => {
        let result = {};
        try {
          result = await res.json();
        } catch {
          result = {};
        }
        if (!res.ok) {
          throw Error(result.error || `Could not load this content (status ${res.status}).`);
        }
        return result;
      })
      .then((data) => {
        if (abortCont.signal.aborted) return;
        setData(data);
        setIsPending(false);
        setError(null);
      })
      .catch((e) => {
        if (e.name !== "AbortError" && !abortCont.signal.aborted) {
          setIsPending(false);
          setError(e.message);
        }
      });
    return () => abortCont.abort();
  }, [url]);

  return { data, isPending, error };
};

export default useFetch;
