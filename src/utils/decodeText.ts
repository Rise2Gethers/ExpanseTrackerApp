const windows1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

// Muitos bancos exportam arquivos em Windows-1252. Lê como UTF-8 e, se os
// bytes não forem UTF-8 válido, usa Windows-1252 para não perder os acentos.
export function decodeText(bytes: Uint8Array) {
  return decodeUtf8(bytes) ?? decodeWindows1252(bytes);
}

function decodeUtf8(bytes: Uint8Array) {
  const text: string[] = [];
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i++];
    if (first < 0x80) {
      text.push(String.fromCharCode(first));
      continue;
    }
    const extra =
      first >= 0xc2 && first <= 0xdf
        ? 1
        : first >= 0xe0 && first <= 0xef
          ? 2
          : first >= 0xf0 && first <= 0xf4
            ? 3
            : 0;
    if (!extra || i + extra > bytes.length) return null;
    let code = first & (0x3f >> extra);
    for (let step = 0; step < extra; step++) {
      const next = bytes[i++];
      if ((next & 0xc0) !== 0x80) return null;
      code = (code << 6) | (next & 0x3f);
    }
    if (
      code < [0, 0x80, 0x800, 0x10000][extra] ||
      code > 0x10ffff ||
      (code >= 0xd800 && code <= 0xdfff)
    )
      return null;
    text.push(String.fromCodePoint(code));
  }
  return text.join("");
}

function decodeWindows1252(bytes: Uint8Array) {
  const text: string[] = [];
  for (const byte of bytes) {
    text.push(
      byte >= 0x80 && byte <= 0x9f
        ? windows1252[byte - 0x80]
        : String.fromCharCode(byte),
    );
  }
  return text.join("");
}
