function compareEntries(a, b) {
  return a.atMs - b.atMs || a.seq - b.seq;
}

/**
 * Creates an O(log n) binary min-heap priority queue for virtual-time events.
 * Events are ordered by `(a.atMs - b.atMs) || (a.seq - b.seq)` for deterministic FIFO
 * execution at equal timestamps.
 */
export function createEventQueue() {
  const heap = [];
  let autoSeq = 0;

  function siftUp(index) {
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (compareEntries(heap[i], heap[parent]) >= 0) {
        break;
      }
      const tmp = heap[i];
      heap[i] = heap[parent];
      heap[parent] = tmp;
      i = parent;
    }
  }

  function siftDown(index) {
    let i = index;
    const len = heap.length;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;

      if (left < len && compareEntries(heap[left], heap[smallest]) < 0) {
        smallest = left;
      }
      if (right < len && compareEntries(heap[right], heap[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === i) {
        break;
      }

      const tmp = heap[i];
      heap[i] = heap[smallest];
      heap[smallest] = tmp;
      i = smallest;
    }
  }

  return {
    push(event) {
      const seq = typeof event.seq === "number" ? event.seq : autoSeq;
      autoSeq += 1;
      heap.push({ event, atMs: event.atMs, seq });
      siftUp(heap.length - 1);
    },

    pop() {
      if (heap.length === 0) {
        return undefined;
      }
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        siftDown(0);
      }
      return top.event;
    },

    peek() {
      return heap.length === 0 ? undefined : heap[0].event;
    },

    size() {
      return heap.length;
    },

    clear() {
      heap.length = 0;
      autoSeq = 0;
    }
  };
}
