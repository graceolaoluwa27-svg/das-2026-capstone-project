// Controllable clock so services and maintenance jobs are deterministic in tests.

export function createClock(initial = new Date()) {
  let currentMs = new Date(initial).getTime();

  return {
    now() {
      return new Date(currentMs);
    },
    advanceBy(ms) {
      currentMs += ms;
      return new Date(currentMs);
    },
    set(date) {
      currentMs = new Date(date).getTime();
      return new Date(currentMs);
    },
  };
}

export const systemClock = {
  now() {
    return new Date();
  },
};
