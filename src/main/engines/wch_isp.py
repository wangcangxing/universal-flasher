#!/usr/bin/env python3
"""
Clean-room WCH CH32/CH5xx ISP engine based on public WCH ISP frame protocol.
Supports USB ISP (VID 0x4348 / PID 0x55E0 via pyusb) and Serial UART ISP (via pyserial).
Licensed under PolyForm Noncommercial License 1.0.0 as part of Universal MCU Flasher.
"""

import argparse
import sys
import time
import serial
from intelhex import IntelHex

ENGINE_VERSION = "1.0.0-cleanroom"
WCH_USB_VID = 0x4348
WCH_USB_PID = 0x55E0
EP_OUT = 0x02
EP_IN = 0x82

CMD_IDENTIFY = 0xA1
CMD_ISP_END = 0xA2
CMD_ISP_KEY = 0xA3
CMD_ERASE = 0xA4
CMD_PROGRAM = 0xA5
CMD_VERIFY = 0xA6
CMD_READ_CONFIG = 0xA7

IDENTIFY_STR = b"MCU ISP & WCH.CN"
CHUNK_SIZE = 56


def wrap_serial_frame(cmd: int, payload: bytes) -> bytes:
    length = len(payload)
    body = bytes([cmd, length & 0xFF, (length >> 8) & 0xFF]) + payload
    checksum = sum(body) & 0xFF
    return b"\x57\xAB" + body + bytes([checksum])


def wrap_usb_frame(cmd: int, payload: bytes) -> bytes:
    length = len(payload)
    return bytes([cmd, length & 0xFF, (length >> 8) & 0xFF]) + payload


def compute_isp_xor_key(uid: bytes, seed: bytes, chip_id: int) -> bytes:
    """Derive 8-byte XOR encryption key per WCH ISP protocol."""
    uid_sum = sum(uid[:8]) & 0xFF
    seed_byte = seed[0] if seed else 0
    key = bytearray(8)
    for i in range(8):
        key[i] = (uid_sum + seed_byte) & 0xFF
    key[7] = (key[7] ^ chip_id) & 0xFF
    return bytes(key)


def xor_encrypt(data: bytes, key: bytes) -> bytes:
    return bytes(b ^ key[i % 8] for i, b in enumerate(data))


def load_firmware_binary(file_path: str) -> bytes:
    if file_path.lower().endswith(".hex"):
        ih = IntelHex(file_path)
        return ih.tobinstr()
    with open(file_path, "rb") as f:
        return f.read()


class SerialTransport:
    def __init__(self, port: str, baud: int):
        self.ser = serial.Serial(port=port, baudrate=baud, timeout=2.0)

    def exchange(self, cmd: int, payload: bytes) -> bytes:
        self.ser.reset_input_buffer()
        self.ser.write(wrap_serial_frame(cmd, payload))
        hdr = self.ser.read(6)
        if len(hdr) < 6 or hdr[0] != 0x55 or hdr[1] != 0xAA:
            raise RuntimeError("Invalid WCH serial ISP response header")
        resp_len = hdr[4] | (hdr[5] << 8)
        data = self.ser.read(resp_len + 1)
        if len(data) < resp_len + 1:
            raise TimeoutError("Short WCH serial ISP response")
        return data[:resp_len]

    def close(self):
        if self.ser and self.ser.is_open:
            self.ser.close()


class UsbTransport:
    def __init__(self):
        import usb.core
        import libusb_package

        backend = libusb_package.get_libusb1_backend()
        self.dev = usb.core.find(idVendor=WCH_USB_VID, idProduct=WCH_USB_PID, backend=backend)
        if self.dev is None:
            raise RuntimeError("No WCH USB ISP device found (VID=0x4348, PID=0x55E0). Hold BOOT and plug USB.")
        self.dev.set_configuration()

    def exchange(self, cmd: int, payload: bytes) -> bytes:
        self.dev.write(EP_OUT, wrap_usb_frame(cmd, payload), timeout=3000)
        raw = bytes(self.dev.read(EP_IN, 64, timeout=3000))
        if len(raw) < 4:
            raise RuntimeError("Short WCH USB ISP response")
        resp_len = raw[2] | (raw[3] << 8)
        return raw[4 : 4 + resp_len]

    def close(self):
        pass


def main():
    parser = argparse.ArgumentParser(description="Clean-room WCH CH32/CH5xx ISP flasher")
    parser.add_argument("--version", action="version", version=f"wch_isp {ENGINE_VERSION}")
    parser.add_argument("-u", "--usb", action="store_true", help="Use USB ISP transport")
    parser.add_argument("-s", "--serial", action="store_true", help="Use Serial ISP transport")
    parser.add_argument("-p", "--port", help="Serial port")
    parser.add_argument("-b", "--baudrate", default="115200")
    parser.add_argument("--no-verify", action="store_true")
    parser.add_argument("--no-reset", action="store_true")
    parser.add_argument("--sectors", type=int, default=64, help="Number of 1KB sectors to erase (default 64)")
    parser.add_argument("command", nargs="?", choices=["flash", "info", "erase"], default="flash")
    parser.add_argument("file", nargs="?", help="Firmware .hex or .bin")
    args = parser.parse_args()

    if args.sectors <= 0:
        parser.error("--sectors must be > 0")

    baud_map = {"Baud115200": 115200, "Baud1m": 1000000, "Baud2m": 2000000}
    baud = baud_map.get(args.baudrate, int(args.baudrate) if str(args.baudrate).isdigit() else 115200)

    transport = SerialTransport(args.port, baud) if args.serial else UsbTransport()
    try:
        ident = transport.exchange(CMD_IDENTIFY, b"\x00\x00" + IDENTIFY_STR)
        chip_id = ident[0] if len(ident) > 0 else 0
        chip_type = ident[1] if len(ident) > 1 else 0
        print(f"Found chip: ID=0x{chip_id:02X}, Type=0x{chip_type:02X}", flush=True)

        cfg = transport.exchange(CMD_READ_CONFIG, b"\x1F\x00")
        uid = cfg[18:26] if len(cfg) >= 26 else b"\x00" * 8
        btver = ".".join(str(b) for b in cfg[14:18]) if len(cfg) >= 18 else "unknown"
        print(f"BTVER: {btver}", flush=True)

        if args.command == "info":
            return

        if args.command == "erase":
            seed = b"\x00" * 30
            transport.exchange(CMD_ISP_KEY, seed)
            sectors = args.sectors
            print(f"Erasing code flash... ({sectors} KB)", flush=True)
            transport.exchange(CMD_ERASE, sectors.to_bytes(4, "little"))
            if not args.no_reset:
                print("Resetting target...", flush=True)
                transport.exchange(CMD_ISP_END, b"\x01")
            print("Erase done", flush=True)
            return

        if not args.file:
            parser.error("Firmware file is required for flash")

        fw = load_firmware_binary(args.file)
        if len(fw) == 0:
            raise RuntimeError("Firmware file is empty")
        # Pad to 8-byte boundary
        if len(fw) % 8 != 0:
            fw += b"\xFF" * (8 - (len(fw) % 8))

        seed = b"\x00" * 30
        transport.exchange(CMD_ISP_KEY, seed)
        key = compute_isp_xor_key(uid, seed, chip_id)

        sectors = max(8, (len(fw) + 1023) // 1024)
        print(f"Erasing code flash ({sectors} KB)...", flush=True)
        transport.exchange(CMD_ERASE, sectors.to_bytes(4, "little"))

        total = len(fw)
        for offset in range(0, total, CHUNK_SIZE):
            chunk = fw[offset : offset + CHUNK_SIZE]
            enc = xor_encrypt(chunk, key)
            pkt = offset.to_bytes(4, "little") + b"\x00" + enc
            res = transport.exchange(CMD_PROGRAM, pkt)
            if res and res[0] != 0:
                raise RuntimeError(f"Program error at 0x{offset:08X}: status 0x{res[0]:02X}")
            pct = int((offset + len(chunk)) * 100 / total)
            print(f"Writing {pct}%", flush=True)

        if not args.no_verify:
            for offset in range(0, total, CHUNK_SIZE):
                chunk = fw[offset : offset + CHUNK_SIZE]
                enc = xor_encrypt(chunk, key)
                pkt = offset.to_bytes(4, "little") + b"\x00" + enc
                res = transport.exchange(CMD_VERIFY, pkt)
                if res and res[0] != 0:
                    raise RuntimeError(f"Verify mismatch at 0x{offset:08X}")
                pct = int((offset + len(chunk)) * 100 / total)
                print(f"Verifying {pct}%", flush=True)

        if not args.no_reset:
            print("Resetting target...", flush=True)
            transport.exchange(CMD_ISP_END, b"\x01")
        print("Flash done", flush=True)
    finally:
        transport.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
