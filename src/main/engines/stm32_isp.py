#!/usr/bin/env python3
"""
Clean-room STM32 USART Bootloader ISP engine based on STMicroelectronics AN3155.
Licensed under PolyForm Noncommercial License 1.0.0 as part of Universal MCU Flasher.
"""

import argparse
import os
import sys
import time
import serial
from intelhex import IntelHex

ENGINE_VERSION = "1.0.0-cleanroom"
ACK = 0x79
NACK = 0x1F

CMD_GET = 0x00
CMD_GET_ID = 0x02
CMD_READ_MEM = 0x11
CMD_GO = 0x21
CMD_WRITE_MEM = 0x31
CMD_ERASE = 0x43
CMD_EXT_ERASE = 0x44


def xor_checksum(data: bytes) -> int:
    val = 0
    for b in data:
        val ^= b
    return val & 0xFF


def encode_address(addr: int) -> bytes:
    raw = addr.to_bytes(4, "big")
    return raw + bytes([xor_checksum(raw)])


def load_firmware_segments(file_path: str, base_address: int = 0x08000000):
    """Load .hex (via IntelHex segments) or .bin into [(start_addr, bytes), ...]."""
    if file_path.lower().endswith(".hex"):
        ih = IntelHex(file_path)
        segments = []
        for start, end in ih.segments():
            segments.append((start, ih.tobinstr(start=start, end=end - 1)))
        return segments
    with open(file_path, "rb") as f:
        return [(base_address, f.read())]


class Stm32An3155Client:
    def __init__(self, port: str, baud: int = 115200, parity: str = "even", timeout: float = 2.0):
        par = serial.PARITY_EVEN if parity == "even" else serial.PARITY_NONE
        self.ser = serial.Serial(
            port=port,
            baudrate=baud,
            bytesize=serial.EIGHTBITS,
            parity=par,
            stopbits=serial.STOPBITS_ONE,
            timeout=timeout,
        )

    def close(self):
        if self.ser and self.ser.is_open:
            self.ser.close()

    def pulse_bootloader(self, swap_rts_dtr=False, reset_high=False, boot0_low=False):
        def set_reset(active: bool):
            level = active if reset_high else (not active)
            if swap_rts_dtr:
                self.ser.rts = level
            else:
                self.ser.dtr = level

        def set_boot0(active: bool):
            level = (not active) if boot0_low else active
            if swap_rts_dtr:
                self.ser.dtr = level
            else:
                self.ser.rts = level

        set_boot0(True)
        set_reset(True)
        time.sleep(0.08)
        set_reset(False)
        time.sleep(0.12)
        self.ser.reset_input_buffer()

    def _expect_ack(self, context: str):
        resp = self.ser.read(1)
        if not resp:
            raise TimeoutError(f"AN3155 timeout waiting ACK ({context})")
        if resp[0] == NACK:
            raise RuntimeError(f"AN3155 NACK received ({context})")
        if resp[0] != ACK:
            raise RuntimeError(f"AN3155 unexpected byte 0x{resp[0]:02X} ({context})")

    def sync(self):
        self.ser.reset_input_buffer()
        self.ser.write(bytes([0x7F]))
        self._expect_ack("sync 0x7F")

    def send_cmd(self, cmd: int):
        self.ser.write(bytes([cmd, cmd ^ 0xFF]))
        self._expect_ack(f"cmd 0x{cmd:02X}")

    def get_commands(self):
        self.send_cmd(CMD_GET)
        n = self.ser.read(1)[0]
        payload = self.ser.read(n + 1)
        self._expect_ack("CMD_GET end")
        return payload[0], list(payload[1:])

    def get_id(self) -> int:
        self.send_cmd(CMD_GET_ID)
        n = self.ser.read(1)[0]
        pid_bytes = self.ser.read(n + 1)
        self._expect_ack("CMD_GET_ID end")
        return int.from_bytes(pid_bytes, "big")

    def mass_erase(self, use_extended: bool):
        if use_extended:
            self.send_cmd(CMD_EXT_ERASE)
            self.ser.write(bytes([0xFF, 0xFF, 0x00]))
            self._expect_ack("extended mass erase")
        else:
            self.send_cmd(CMD_ERASE)
            self.ser.write(bytes([0xFF, 0x00]))
            self._expect_ack("standard mass erase")

    def write_chunk(self, addr: int, chunk: bytes):
        if not (1 <= len(chunk) <= 256):
            raise ValueError("AN3155 write chunk must be 1..256 bytes")
        self.send_cmd(CMD_WRITE_MEM)
        self.ser.write(encode_address(addr))
        self._expect_ack("write address")
        n_minus_1 = len(chunk) - 1
        frame = bytes([n_minus_1]) + chunk
        frame += bytes([xor_checksum(frame)])
        self.ser.write(frame)
        self._expect_ack("write payload")

    def read_chunk(self, addr: int, length: int) -> bytes:
        if not (1 <= length <= 256):
            raise ValueError("AN3155 read chunk must be 1..256 bytes")
        self.send_cmd(CMD_READ_MEM)
        self.ser.write(encode_address(addr))
        self._expect_ack("read address")
        n_minus_1 = length - 1
        self.ser.write(bytes([n_minus_1, n_minus_1 ^ 0xFF]))
        self._expect_ack("read length")
        data = self.ser.read(length)
        if len(data) != length:
            raise TimeoutError("AN3155 short read")
        return data


def main():
    parser = argparse.ArgumentParser(description="Clean-room STM32 AN3155 USART ISP flasher")
    parser.add_argument("--version", action="version", version=f"stm32_isp {ENGINE_VERSION}")
    parser.add_argument("-p", "--port", help="Serial port (e.g. COM3)")
    parser.add_argument("-b", "--baud", type=int, default=115200)
    parser.add_argument("-a", "--address", default="0x08000000")
    parser.add_argument("-P", "--parity", choices=["even", "none"], default="even")
    parser.add_argument("-s", "--swap-rts-dtr", action="store_true")
    parser.add_argument("-R", "--reset-active-high", action="store_true")
    parser.add_argument("-B", "--boot0-active-low", action="store_true")
    parser.add_argument("-e", "--erase", action="store_true", default=True)
    parser.add_argument("-v", "--verify", action="store_true", default=True)
    parser.add_argument("--info", "--info-only", dest="info_only", action="store_true", help="Probe bootloader version and chip ID only")
    parser.add_argument("--erase-only", action="store_true", help="Mass erase flash only")
    parser.add_argument("--read", help="Read flash memory to output binary file")
    parser.add_argument("--length", type=lambda s: int(s, 0), default=65536, help="Bytes to read for --read (default 65536)")
    parser.add_argument("file", nargs="?", help="Firmware .hex or .bin")
    args = parser.parse_args()

    if not args.port:
        parser.error("--port is required")
    if args.read is not None and not args.read.strip():
        parser.error("--read output file path must not be empty")
    if args.length <= 0:
        parser.error("--length must be > 0")
    if not args.info_only and not args.erase_only and not args.read and not args.file:
        parser.error("firmware file is required unless --info-only, --erase-only, or --read is specified")

    if not args.info_only and not args.erase_only and not args.read:
        base_addr = int(args.address, 0)
        segments = load_firmware_segments(args.file, base_addr)
        total_bytes = sum(len(data) for _, data in segments)
        if total_bytes == 0:
            raise RuntimeError("Firmware file is empty")

    client = Stm32An3155Client(args.port, args.baud, args.parity)
    try:
        client.pulse_bootloader(args.swap_rts_dtr, args.reset_active_high, args.boot0_active_low)
        client.sync()
        bl_ver, cmds = client.get_commands()
        pid = client.get_id()
        print(f"Bootloader version: 0x{bl_ver:02X}", flush=True)
        print(f"Chip id: 0x{pid:04X}", flush=True)

        if args.info_only:
            cmd_hex = ", ".join(f"0x{c:02X}" for c in cmds)
            print(f"Supported commands: {cmd_hex}", flush=True)
            return

        if args.erase_only:
            print("Erasing flash memory...", flush=True)
            client.mass_erase(CMD_EXT_ERASE in cmds)
            print("Erase done", flush=True)
            return

        if args.read:
            read_addr = int(args.address, 0)
            total_len = args.length
            buf = bytearray()
            offset = 0
            while offset < total_len:
                chunk_len = min(256, total_len - offset)
                buf.extend(client.read_chunk(read_addr + offset, chunk_len))
                offset += chunk_len
                pct = int(offset * 100 / total_len)
                print(f"Reading {pct}%", flush=True)
            out_dir = os.path.dirname(os.path.abspath(args.read))
            if out_dir:
                os.makedirs(out_dir, exist_ok=True)
            with open(args.read, "wb") as f:
                f.write(buf)
            print(f"Read {len(buf)} bytes to {args.read}", flush=True)
            return

        if args.erase:
            print("Erasing flash memory...", flush=True)
            client.mass_erase(CMD_EXT_ERASE in cmds)

        written = 0
        for seg_addr, data in segments:
            offset = 0
            while offset < len(data):
                chunk = data[offset : offset + 256]
                client.write_chunk(seg_addr + offset, chunk)
                offset += len(chunk)
                written += len(chunk)
                pct = int(written * 100 / total_bytes)
                print(f"Writing {pct}%", flush=True)

        if args.verify:
            verified = 0
            for seg_addr, data in segments:
                offset = 0
                while offset < len(data):
                    chunk = data[offset : offset + 256]
                    actual = client.read_chunk(seg_addr + offset, len(chunk))
                    if actual != chunk:
                        raise RuntimeError(f"Verify mismatch at 0x{seg_addr + offset:08X}")
                    offset += len(chunk)
                    verified += len(chunk)
                    pct = int(verified * 100 / total_bytes)
                    print(f"Verifying {pct}%", flush=True)
            print("Verification OK", flush=True)
    finally:
        client.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
