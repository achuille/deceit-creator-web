// The page owns its File. The worker receives one transferable ArrayBuffer
// at a time, then acknowledges the number of bytes processed.
let hash = null;
let received = 0;
let size = 0;
self.onmessage = async ({ data }) => {
  try {
    if (!hash) {
      size = data.size;
      if (!Number.isSafeInteger(size) || size <= 0) throw Error();
      hash = await self.hashwasm.createSHA256();
      hash.init();
    } else {
      if (!(data instanceof ArrayBuffer) || !data.byteLength || received + data.byteLength > size)
        throw Error();
      hash.update(new Uint8Array(data));
      received += data.byteLength;
    }
    if (received === size) {
      self.postMessage({ sha256: hash.digest('hex') });
    } else {
      self.postMessage({ received });
    }
  } catch {
    self.postMessage({ error: true });
  }
};
