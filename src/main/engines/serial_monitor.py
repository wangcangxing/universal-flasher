#!/usr/bin/env python3
"""
Clean-room lightweight serial monitor engine based on pyserial.
Licensed under PolyForm Noncommercial License 1.0.0 as part of Universal MCU Flasher.
"""

import argparse
import sys
import threading
import serial

ENGINE_VERSION = "1.0.0-cleanroom"


def configure_stdio(encoding: str = "utf-8"):
    for stream in (sys.stdout, sys.stdin, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
            except Exception:
                pass


def main():
    parser = argparse.ArgumentParser(description="Clean-room lightweight serial monitor")
    parser.add_argument("--version", action="version", version=f"serial_monitor {ENGINE_VERSION}")
    parser.add_argument("-p", "--port", help="Serial port (e.g. COM3)")
    parser.add_argument("-b", "--baud", type=int, default=115200, help="Baud rate (default: 115200)")
    parser.add_argument("--encoding", default="utf-8", help="Serial text encoding (default: utf-8)")
    args = parser.parse_args()

    if not args.port:
        parser.error("--port is required")
    if args.baud <= 0:
        parser.error("--baud must be positive")

    configure_stdio(args.encoding)

    ser = serial.Serial(port=args.port, baudrate=args.baud, timeout=0.1)
    stop_event = threading.Event()
    rx_error = [False]

    def rx_loop():
        try:
            while not stop_event.is_set():
                waiting = getattr(ser, "in_waiting", 0) or 0
                chunk = ser.read(waiting if waiting > 0 else 1)
                if chunk:
                    text = chunk.decode(args.encoding, errors="replace")
                    sys.stdout.write(text)
                    sys.stdout.flush()
        except serial.SerialException as exc:
            rx_error[0] = True
            print(f"SERIAL_ERROR: {exc}", file=sys.stderr, flush=True)
            stop_event.set()
        except Exception as exc:
            rx_error[0] = True
            print(f"RX_ERROR: {exc}", file=sys.stderr, flush=True)
            stop_event.set()

    def tx_loop():
        try:
            while not stop_event.is_set():
                line = sys.stdin.readline()
                if line == "":
                    stop_event.set()
                    break
                if stop_event.is_set():
                    break
                data = line.encode(args.encoding, errors="replace")
                if data:
                    ser.write(data)
                    ser.flush()
        except (serial.SerialException, OSError, ValueError) as exc:
            if not stop_event.is_set():
                print(f"TX_ERROR: {exc}", file=sys.stderr, flush=True)
            stop_event.set()
        except Exception as exc:
            if not stop_event.is_set():
                print(f"TX_ERROR: {exc}", file=sys.stderr, flush=True)
            stop_event.set()

    rx_thread = threading.Thread(target=rx_loop, name="serial-rx")
    tx_thread = threading.Thread(target=tx_loop, name="serial-tx", daemon=True)

    try:
        rx_thread.start()
        tx_thread.start()
        while not stop_event.is_set() and rx_thread.is_alive():
            stop_event.wait(0.1)
    except KeyboardInterrupt:
        stop_event.set()
    finally:
        stop_event.set()
        if rx_thread.is_alive():
            rx_thread.join(timeout=0.5)
        try:
            if ser and ser.is_open:
                ser.close()
        except Exception:
            pass

    if rx_error[0]:
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
