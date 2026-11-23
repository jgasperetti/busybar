// BUSY Bar state.proto and input.proto
// https://github.com/busy-app/busybar-protobuf/tree/dba670e2ddb5cda511af997ca5fcb1254e90917f
function* fields(bytes) {
  let offset = 0;

  function varint() {
    let value = 0;
    for (let shift = 0; shift < 70 && offset < bytes.length; shift += 7) {
      const byte = bytes[offset++];
      if (shift === 63 && byte > 1) break;
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
    }
    throw new RangeError("Invalid protobuf varint");
  }

  function take(size) {
    const end = offset + size;
    if (end > bytes.length) throw new RangeError("Truncated protobuf field");
    const data = bytes.subarray(offset, end);
    offset = end;
    return data;
  }

  while (offset < bytes.length) {
    const tag = varint();
    const number = Math.floor(tag / 8);
    if (number === 0 || number > 0x1fff_ffff) throw new RangeError("Invalid protobuf field");
    switch (tag % 8) {
      case 0: yield [number, varint()]; break;
      case 1: take(8); break;
      case 2: yield [number, take(varint())]; break;
      case 5: take(4); break;
      default: throw new RangeError("Unsupported protobuf wire type");
    }
  }
}

function* messages(bytes, fieldNumber) {
  for (const [number, value] of fields(bytes)) {
    if (number === fieldNumber && value instanceof Uint8Array) yield value;
  }
}

function isStartPress(bytes) {
  let button = 0;
  let action = 0; // PRESS is the omitted default in proto3.
  for (const [number, value] of fields(bytes)) {
    if (typeof value !== "number") continue;
    if (number === 1) button = value;
    if (number === 2) action = value;
  }
  return button === 2 && action === 0;
}

export function countTopButtonPresses(bytes) {
  let count = 0;
  // State.updates -> StateUpdate.input -> InputEvent.button_event
  for (const update of messages(bytes, 2)) {
    for (const input of messages(update, 11)) {
      for (const button of messages(input, 1)) {
        if (isStartPress(button)) count += 1;
      }
    }
  }
  return count;
}

export function openTopButtonStream(url, onPress, onClose) {
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";
  let closed = false;
  const timer = setTimeout(close, 4_000);

  function enable() {
    clearTimeout(timer);
    socket.send('{"enable":true}');
  }

  function receive({ data }) {
    if (!(data instanceof ArrayBuffer)) return;
    let count;
    try {
      count = countTopButtonPresses(new Uint8Array(data));
    } catch (error) {
      if (error instanceof RangeError) return;
      throw error;
    }
    for (let i = 0; i < count && !closed; i += 1) onPress();
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    socket.removeEventListener("open", enable);
    socket.removeEventListener("message", receive);
    socket.removeEventListener("error", close);
    socket.removeEventListener("close", close);
    if (socket.readyState < WebSocket.CLOSING) socket.close();
    onClose();
  }

  socket.addEventListener("open", enable);
  socket.addEventListener("message", receive);
  socket.addEventListener("error", close);
  socket.addEventListener("close", close);
  return close;
}
