/** A decoded protobuf field value: a varint, or the bytes of a length-delimited field. */
export type ProtoFieldValue = bigint | Uint8Array;

export type ProtoFields = Map<number, ProtoFieldValue[]>;

const WIRE_VARINT = 0;
const WIRE_FIXED64 = 1;
const WIRE_LENGTH_DELIMITED = 2;
const WIRE_FIXED32 = 5;

function readVarint(bytes: Uint8Array, start: number): { value: bigint; next: number } | null {
  let value = 0n;
  let shift = 0n;
  for (let offset = start; offset < bytes.length && shift < 70n; offset += 1) {
    const byte = bytes[offset]!;
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value, next: offset + 1 };
    shift += 7n;
  }
  return null;
}

/**
 * Reads the top-level fields of a protobuf message without a schema. Varint and length-delimited
 * fields are kept; fixed-width fields are skipped. Returns null when the bytes are not a valid message.
 */
export function readProtoFields(bytes: Uint8Array): ProtoFields | null {
  const fields: ProtoFields = new Map();
  let offset = 0;
  while (offset < bytes.length) {
    const tag = readVarint(bytes, offset);
    if (!tag) return null;
    offset = tag.next;
    const fieldNumber = Number(tag.value >> 3n);
    const wireType = Number(tag.value & 7n);
    let value: ProtoFieldValue | null = null;
    if (wireType === WIRE_VARINT) {
      const varint = readVarint(bytes, offset);
      if (!varint) return null;
      value = varint.value;
      offset = varint.next;
    } else if (wireType === WIRE_LENGTH_DELIMITED) {
      const length = readVarint(bytes, offset);
      if (!length) return null;
      const end = length.next + Number(length.value);
      if (end > bytes.length) return null;
      value = bytes.subarray(length.next, end);
      offset = end;
    } else if (wireType === WIRE_FIXED64) {
      offset += 8;
    } else if (wireType === WIRE_FIXED32) {
      offset += 4;
    } else {
      return null;
    }
    if (offset > bytes.length) return null;
    if (value === null) continue;
    const existing = fields.get(fieldNumber);
    if (existing) existing.push(value);
    else fields.set(fieldNumber, [value]);
  }
  return fields;
}

/** The first value of a varint field as a non-negative safe integer, or null when absent or too large. */
export function protoUint(fields: ProtoFields, fieldNumber: number): number | null {
  const value = fields.get(fieldNumber)?.[0];
  if (typeof value !== "bigint" || value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(value);
}

/** The first value of a length-delimited field decoded as a nested message, or null. */
export function protoMessage(fields: ProtoFields, fieldNumber: number): ProtoFields | null {
  const value = fields.get(fieldNumber)?.[0];
  return value instanceof Uint8Array ? readProtoFields(value) : null;
}
