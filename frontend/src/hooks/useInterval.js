import { useEffect, useRef } from 'react';

/** Repeatedly invoke `fn` every `ms` ms. Pass null to pause. */
export function useInterval(fn, ms) {
  const saved = useRef(fn);
  useEffect(() => {
    saved.current = fn;
  }, [fn]);
  useEffect(
    () => {
      if (ms == null) return undefined;
      const id = setInterval(() => saved.current(), ms);
      return () => clearInterval(id);
    },
    [ms],
  );
}
