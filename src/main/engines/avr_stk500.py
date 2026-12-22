#!/usr/bin/env python3
"""
Clean-room AVR STK500v1 (Arduino Bootloader) ISP engine based on Microchip AVR061.
Licensed under PolyForm Noncommercial License 1.0.0 as part of Universal MCU Flasher.
"""

import argparse
import os
import sys
import time
import serial
from intelhex import IntelHex

ENGINE_VERSION = "1.0.0-cleanroom"

STK_OK = 0x10
STK_INSYNC = 0x14
CRC_EOP = 0x20

CMND_STK_GET_SYNC = 0x30
CMND_STK_ENTER_PROGMODE = 0x50
CMND_STK_LEAVE_PROGMODE = 0x51
CMND_STK_CHIP_ERASE = 0x52
CMND_STK_LOAD_ADDRESS = 0x55
CMND_STK_PROG_PAGE = 0x64
CMND_STK_READ_PAGE = 0x74
CMND_STK_READ_SIGN = 0x75

AVR_PARTS = {
    "m328p": {"name": "ATmega328P", "sig": b"\x1E\x95\x0F", "page_size": 128},
    "m2560": {"name": "ATmega2560", "sig": b"\x1E\x98\x01", "page_size": 256},
    "m32u4": {"name": "ATmega32U4", "sig": b"\x1E\x95\x87", "page_size": 128},
    "m16": {"name": "ATmega16", "sig": b"\x1E\x94\x03", "page_size": 128},
    "m8": {"name": "ATmega8", "sig": b"\x1E\x93\x07", "page_size": 64},
}


def encode_word_address(byte_addr: int) -> bytes:
    """AVR061 LOAD_ADDRESS uses 16-bit word addressing in little-endian."""
    word_addr = byte_addr >> 1
    return bytes([word_addr & 0xFF, (word_addr >> 8) & 0xFF])


def load_avr_flash(file_path: str) -> bytes:
    if file_path.lower().endswith(".hex"):
        ih = IntelHex(file_path)
        return ih.tobinstr()
    with open(file_path, "rb") as f:
        return f.read()


class Stk500Client:
    def __init__(self, port: str, baud: int = 115200):
        self.ser = serial.Serial(port=port, baudrate=baud, timeout=1.2)

    def close(self):
        if self.ser and self.ser.is_open:
            self.ser.close()

    def pulse_reset(self):
        self.ser.dtr = False
        self.ser.rts = False
        time.sleep(0.05)
        self.ser.dtr = True
        self.ser.rts = True
        time.sleep(0.25)
        self.ser.reset_input_buffer()

    def _cmd(self, payload: bytes, resp_len: int = 0) -> bytes:
        self.ser.write(payload + bytes([CRC_EOP]))
        insync = self.ser.read(1)
        if not insync or insync[0] != STK_INSYNC:
            raise RuntimeError("STK500 out of sync (expected 0x14)")
        body = self.ser.read(resp_len)
        if len(body) != resp_len:
            raise TimeoutError("STK500 short response")
        ok = self.ser.read(1)
        if not ok or ok[0] != STK_OK:
            raise RuntimeError("STK500 expected STK_OK (0x10)")
        return body

    def sync(self, retries: int = 5):
        for _ in range(retries):
            try:
                self.ser.reset_input_buffer()
                self._cmd(bytes([CMND_STK_GET_SYNC]))
                return
            except Exception:
                time.sleep(0.1)
        raise TimeoutError("Failed to sync with AVR Bootloader (STK500v1)")

    def read_signature(self) -> bytes:
        return self._cmd(bytes([CMND_STK_READ_SIGN]), resp_len=3)

    def enter_progmode(self):
        self._cmd(bytes([CMND_STK_ENTER_PROGMODE]))

    def leave_progmode(self):
        self._cmd(bytes([CMND_STK_LEAVE_PROGMODE]))

    def chip_erase(self):
        self._cmd(bytes([CMND_STK_CHIP_ERASE]))

    def load_address(self, byte_addr: int):
        self._cmd(bytes([CMND_STK_LOAD_ADDRESS]) + encode_word_address(byte_addr))

    def prog_page(self, data: bytes):
        n = len(data)
        hdr = bytes([CMND_STK_PROG_PAGE, (n >> 8) & 0xFF, n & 0xFF, ord("F")])
        self._cmd(hdr + data)

    def read_page(self, length: int) -> bytes:
        hdr = bytes([CMND_STK_READ_PAGE, (length >> 8) & 0xFF, length & 0xFF, ord("F")])
        return self._cmd(hdr, resp_len=length)


def main():
    parser = argparse.ArgumentParser(description="Clean-room AVR STK500v1 flasher")
    parser.add_argument("--version", action="version", version=f"avr_stk500 {ENGINE_VERSION}")
    parser.add_argument("-p", "--part", default="m328p")
    parser.add_argument("-c", "--programmer", default="arduino")
    parser.add_argument("-P", "--port", help="Serial port")
    parser.add_argument("-b", "--baud", type=int, default=115200)
    parser.add_argument("--info", "--info-only", dest="info_only", action="store_true", help="Read device signature only")
    parser.add_argument("--erase", action="store_true", help="Chip erase only")
    parser.add_argument("--read", help="Read flash memory to output binary file")
    parser.add_argument("--length", type=lambda s: int(s, 0), default=32768, help="Bytes to read for --read (default 32768)")
    parser.add_argument("file", nargs="?", help="Firmware .hex or .bin")
    args = parser.parse_args()

    if args.programmer == "usbasp":
        raise RuntimeError("USBasp hardware programmer requires external avrdude; select arduino/stk500v1 for built-in STK500v1 engine.")
    if not args.port:
        parser.error("--port is required")
    if args.read is not None and not args.read.strip():
        parser.error("--read output file path must not be empty")
    if args.length <= 0:
        parser.error("--length must be > 0")
    if not args.info_only and not args.erase and not args.read and not args.file:
        parser.error("firmware file is required unless --info-only, --erase, or --read is specified")

    part_info = AVR_PARTS.get(args.part, AVR_PARTS["m328p"])
    page_size = part_info["page_size"]
    fw = b""
    if not args.info_only and not args.erase and not args.read:
        fw = load_avr_flash(args.file)
        if len(fw) == 0:
            raise RuntimeError("Firmware file is empty")

    client = Stk500Client(args.port, args.baud)
    try:
        client.pulse_reset()
        client.sync()
        sig = client.read_signature()
        print(f"Device signature = 0x{sig.hex()}", flush=True)
        print(f"Part: {part_info['name']}", flush=True)

        if args.info_only:
            return

        client.enter_progmode()
        if args.erase:
            print("Erasing flash memory...", flush=True)
            client.chip_erase()
            client.leave_progmode()
            print("Erase done", flush=True)
            return

        if args.read:
            total = args.length
            buf = bytearray()
            for offset in range(0, total, page_size):
                chunk_len = min(page_size, total - offset)
                client.load_address(offset)
                buf.extend(client.read_page(chunk_len))
                pct = int(min(total, offset + chunk_len) * 100 / total)
                print(f"Reading | {'#' * (pct // 2):50s} | {pct}%", flush=True)
            client.leave_progmode()
            out_dir = os.path.dirname(os.path.abspath(args.read))
            if out_dir:
                os.makedirs(out_dir, exist_ok=True)
            with open(args.read, "wb") as f:
                f.write(buf)
            print(f"Read {len(buf)} bytes to {args.read}", flush=True)
            return

        total = len(fw)
        for offset in range(0, total, page_size):
            page = fw[offset : offset + page_size]
            if len(page) < page_size:
                page += b"\xFF" * (page_size - len(page))
            client.load_address(offset)
            client.prog_page(page)
            pct = int(min(total, offset + page_size) * 100 / total)
            print(f"Writing | {'#' * (pct // 2):50s} | {pct}%", flush=True)

        for offset in range(0, total, page_size):
            expected = fw[offset : offset + page_size]
            client.load_address(offset)
            actual = client.read_page(len(expected))
            if actual != expected:
                raise RuntimeError(f"Verify mismatch at 0x{offset:04X}")
            pct = int(min(total, offset + page_size) * 100 / total)
            print(f"Reading | {'#' * (pct // 2):50s} | {pct}%", flush=True)

        client.leave_progmode()
        print(f"{total} bytes of flash verified", flush=True)
    finally:
        client.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
