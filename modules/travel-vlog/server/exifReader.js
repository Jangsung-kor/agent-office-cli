const fs = require('fs');

const MAX_EXIF_READ_BYTES = 128 * 1024;

/**
 * EXIF 날짜 문자열("YYYY:MM:DD HH:MM:SS")을 ISO 문자열로 변환
 * @author Jangsung
 * @param {String} raw
 * @return {String|null}
 */
function parseExifDateString(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const isoLocal = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const d = new Date(isoLocal);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

/**
 * TIFF 버퍼에서 부호 없는 16/32비트 정수 읽기
 */
function readU16(buf, offset, littleEndian) {
  if (offset < 0 || offset + 2 > buf.length) return 0;
  return littleEndian ? buf.readUInt16LE(offset) : buf.readUInt16BE(offset);
}

function readU32(buf, offset, littleEndian) {
  if (offset < 0 || offset + 4 > buf.length) return 0;
  return littleEndian ? buf.readUInt32LE(offset) : buf.readUInt32BE(offset);
}

/**
 * TIFF RATIONAL(분자/분모) 3개(도·분·초)를 소수점 위도/경도로 변환
 */
function readGpsDms(buf, tiffStart, valueOffset, littleEndian) {
  const base = tiffStart + valueOffset;
  if (base < 0 || base + 24 > buf.length) return null;
  const nums = [];
  for (let i = 0; i < 3; i++) {
    const num = readU32(buf, base + i * 8, littleEndian);
    const den = readU32(buf, base + i * 8 + 4, littleEndian);
    if (!den) return null;
    nums.push(num / den);
  }
  return nums[0] + nums[1] / 60 + nums[2] / 3600;
}

/**
 * TIFF ASCII 태그 문자열 읽기
 */
function readAsciiTag(buf, tiffStart, entryOffset, count, littleEndian) {
  if (count <= 0 || count > 128) return '';
  const dataOffset = count <= 4
    ? entryOffset + 8
    : tiffStart + readU32(buf, entryOffset + 8, littleEndian);
  if (dataOffset < 0 || dataOffset + count > buf.length) return '';
  return buf.slice(dataOffset, dataOffset + count).toString('ascii').replace(/\0+$/, '').trim();
}

/**
 * JPEG 버퍼에서 EXIF 촬영 시각(DateTimeOriginal 등)과 GPS 좌표 추출
 * @author Jangsung
 * @param {Buffer} buf
 * @return {Object}
 */
function parseJpegExifBuffer(buf) {
  const result = { takenAtIso: null, gps: null };
  if (!Buffer.isBuffer(buf) || buf.length < 12) return result;
  // JPEG SOI(0xFFD8) 확인
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return result;

  let offset = 2;
  let tiffStart = -1;

  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2) break;

    if (marker === 0xe1 && offset + 10 <= buf.length) {
      const header = buf.slice(offset + 4, offset + 10).toString('ascii');
      if (header === 'Exif\0\0') {
        tiffStart = offset + 10;
        break;
      }
    }
    offset += 2 + segLen;
  }

  if (tiffStart < 0 || tiffStart + 8 > buf.length) return result;
  const endianTag = buf.slice(tiffStart, tiffStart + 2).toString('ascii');
  const littleEndian = endianTag === 'II';
  if (!littleEndian && endianTag !== 'MM') return result;

  const firstIfdRel = readU32(buf, tiffStart + 4, littleEndian);
  const ifd0Offset = tiffStart + firstIfdRel;
  if (ifd0Offset + 2 > buf.length) return result;

  let dateTime0 = null;
  let dateTimeOriginal = null;
  let dateTimeDigitized = null;
  let exifIfdRel = 0;
  let gpsIfdRel = 0;

  const ifd0Count = readU16(buf, ifd0Offset, littleEndian);
  for (let i = 0; i < ifd0Count; i++) {
    const entry = ifd0Offset + 2 + i * 12;
    if (entry + 12 > buf.length) break;
    const tag = readU16(buf, entry, littleEndian);
    const count = readU32(buf, entry + 4, littleEndian);
    if (tag === 0x0132) {
      dateTime0 = parseExifDateString(readAsciiTag(buf, tiffStart, entry, count, littleEndian));
    } else if (tag === 0x8769) {
      exifIfdRel = readU32(buf, entry + 8, littleEndian);
    } else if (tag === 0x8825) {
      gpsIfdRel = readU32(buf, entry + 8, littleEndian);
    }
  }

  if (exifIfdRel > 0) {
    const exifOff = tiffStart + exifIfdRel;
    if (exifOff + 2 <= buf.length) {
      const exifCount = readU16(buf, exifOff, littleEndian);
      for (let i = 0; i < exifCount; i++) {
        const entry = exifOff + 2 + i * 12;
        if (entry + 12 > buf.length) break;
        const tag = readU16(buf, entry, littleEndian);
        const count = readU32(buf, entry + 4, littleEndian);
        if (tag === 0x9003) {
          dateTimeOriginal = parseExifDateString(readAsciiTag(buf, tiffStart, entry, count, littleEndian));
        } else if (tag === 0x9004) {
          dateTimeDigitized = parseExifDateString(readAsciiTag(buf, tiffStart, entry, count, littleEndian));
        }
      }
    }
  }

  result.takenAtIso = dateTimeOriginal || dateTimeDigitized || dateTime0 || null;

  if (gpsIfdRel > 0) {
    const gpsOff = tiffStart + gpsIfdRel;
    if (gpsOff + 2 <= buf.length) {
      const gpsCount = readU16(buf, gpsOff, littleEndian);
      let latRef = 'N';
      let lngRef = 'E';
      let latVal = null;
      let lngVal = null;
      for (let i = 0; i < gpsCount; i++) {
        const entry = gpsOff + 2 + i * 12;
        if (entry + 12 > buf.length) break;
        const tag = readU16(buf, entry, littleEndian);
        const count = readU32(buf, entry + 4, littleEndian);
        if (tag === 0x0001) {
          latRef = readAsciiTag(buf, tiffStart, entry, count, littleEndian) || 'N';
        } else if (tag === 0x0002) {
          latVal = readGpsDms(buf, tiffStart, readU32(buf, entry + 8, littleEndian), littleEndian);
        } else if (tag === 0x0003) {
          lngRef = readAsciiTag(buf, tiffStart, entry, count, littleEndian) || 'E';
        } else if (tag === 0x0004) {
          lngVal = readGpsDms(buf, tiffStart, readU32(buf, entry + 8, littleEndian), littleEndian);
        }
      }
      if (latVal !== null && lngVal !== null) {
        const lat = Number((latRef.toUpperCase() === 'S' ? -latVal : latVal).toFixed(6));
        const lng = Number((lngRef.toUpperCase() === 'W' ? -lngVal : lngVal).toFixed(6));
        result.gps = { lat, lng };
      }
    }
  }

  return result;
}

/**
 * 디스크 사진 파일의 EXIF 촬영 시각·GPS·크기 메타 조회 (EXIF 미존재 시 mtimeMs fallback)
 * @author Jangsung
 * @param {String} filePath
 * @return {Object}
 */
function readPhotoMeta(filePath) {
  const stat = fs.statSync(filePath);
  const fallbackIso = new Date(stat.mtimeMs).toISOString();
  let exif = { takenAtIso: null, gps: null };

  try {
    const readLen = Math.min(stat.size, MAX_EXIF_READ_BYTES);
    if (readLen > 12) {
      const fd = fs.openSync(filePath, 'r');
      try {
        const buf = Buffer.alloc(readLen);
        fs.readSync(fd, buf, 0, readLen, 0);
        exif = parseJpegExifBuffer(buf);
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch (_) {}

  return {
    size: stat.size,
    takenAtIso: exif.takenAtIso || fallbackIso,
    hasExifDate: Boolean(exif.takenAtIso),
    gps: exif.gps
  };
}

module.exports = {
  parseJpegExifBuffer,
  readPhotoMeta
};
