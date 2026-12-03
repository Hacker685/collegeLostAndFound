// Checks and cleans an uploaded JPEG: finds its size, throws away EXIF/GPS and comment data, and cuts off anything after the end of the image.
const MAX_SIDE = 4096;
const bad = msg => { const e = new Error(msg); e.status = 400; throw e; };

function sanitizeJpeg(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) bad('No image was received.');
  if (buf[0] !== 0xFF || buf[1] !== 0xD8 || buf[2] !== 0xFF) bad('That file is not a JPEG image.');
  const keep = [Buffer.from([0xFF, 0xD8])];
  let i = 2, width = 0, height = 0, components = 0, rest = null;
  while (i < buf.length) {
    if (buf[i] !== 0xFF) bad('The image file is damaged.');
    while (buf[i] === 0xFF) i++;                                   // skip fill bytes
    const marker = buf[i++];
    if (marker === 0xD9 || marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) bad('The image file is damaged.');
    if (i + 2 > buf.length) bad('The image file is damaged.');
    const len = buf.readUInt16BE(i);
    if (len < 2 || i + len > buf.length) bad('The image file is damaged.');
    const segment = buf.subarray(i - 2, i + len);                  // marker (2 bytes) + length + data
    if ([0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF].includes(marker)) bad('This kind of JPEG is not supported. Please use a normal photo.');
    if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2) {   // start of frame: size and colour info
      if (len < 8) bad('The image file is damaged.');
      const precision = buf[i + 2]; height = buf.readUInt16BE(i + 3); width = buf.readUInt16BE(i + 5); components = buf[i + 7];
      if (precision !== 8 || (components !== 1 && components !== 3)) bad('This kind of JPEG is not supported. Please use a normal colour or grey photo.');
      if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) bad(`The photo is too large (maximum ${MAX_SIDE} pixels on each side).`);
    }
    const isMetadata = (marker >= 0xE1 && marker <= 0xEF && marker !== 0xEE) || marker === 0xFE;   // EXIF/GPS, XMP, ICC, comments...
    if (!isMetadata) keep.push(segment);
    i += len;
    if (marker === 0xDA) { rest = buf.subarray(i); break; }        // start of scan: compressed picture data follows
  }
  if (!rest || !width) bad('The image file is damaged.');
  const end = rest.lastIndexOf(Buffer.from([0xFF, 0xD9]));
  if (end < 0) bad('The image file is incomplete.');
  keep.push(rest.subarray(0, end + 2));                            // drop anything hidden after the end-of-image marker
  return { data: Buffer.concat(keep), width, height, components };
}
module.exports = { sanitizeJpeg, MAX_SIDE };
