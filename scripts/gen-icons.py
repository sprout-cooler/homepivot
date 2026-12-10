import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "infra" / "fnos"


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def write_png(name: str, size: int) -> None:
    color = bytes((29, 78, 216))
    raw = b"".join(b"\x00" + color * size for _ in range(size))
    data = b"\x89PNG\r\n\x1a\n"
    data += png_chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    data += png_chunk(b"IDAT", zlib.compress(raw))
    data += png_chunk(b"IEND", b"")
    (ROOT / name).write_bytes(data)


write_png("ICON.PNG", 64)
write_png("ICON_256.PNG", 256)
print("图标已生成")
