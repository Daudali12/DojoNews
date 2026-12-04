import { useEffect, useState } from "react";
import { apiFetch } from "./api";

const useFetch = (url) => {
  const [data, setData] = useState(null);
  const [isPending, setIsPending] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const abortCont = new AbortController();
    apiFetch(url, { signal: abortCont.signal })
      .then(async (res) => {
        const result = await res.json();
        if (!res.ok) {
          throw Error(result.error || "Could not fetch the data for that resource");
        }
        return result;
      })
      .then((data) => {
        setData(data);
        setIsPending(false);
        setError(null);
      })
      .catch((e) => {
        if (e.name !== "AbortError") {
          setIsPending(false);
          setError(e.message);
        }
      });
    return () => abortCont.abort();
  }, [url]);

  return { data, isPending, error };
};

export default useFetch;
