#!/usr/bin/env python3
"""Negative controls: what must never count as a match. Needs ziglang."""
import base64
import json
import tempfile
import unittest
from pathlib import Path

import ltd_task as t

FLAGS = ["-target", "thumb-freestanding-eabi", "-mcpu=cortex_m3", "-mthumb", "-std=c11", "-O2",
         "-ffreestanding", "-fno-builtin", "-ffunction-sections", "-g0", "-c"]
CONTEXT = "#include <stdint.h>\nextern int alpha(int); extern int beta(int);\nextern int table[4]; extern int other[4];\n"
ORIGINAL = "int f(int x) { return alpha(x + 1) + table[2] + 0x12345678; }"


def task(work: Path, original: str = ORIGINAL) -> None:
    obj, errors = t.compile_object("zig-cc-0.16.0", FLAGS, original, CONTEXT)
    assert obj, errors
    fn = t.elf_functions(obj)["f"]
    (work / "task.json").write_text(json.dumps({
        "symbol": "f", "compiler": "zig-cc-0.16.0", "flags": FLAGS, "relocations": fn["relocations"],
        "code": base64.b64encode(fn["code"]).decode(), "asm": t.disassemble(fn["code"])}))
    (work / "context.h").write_text(CONTEXT)


class Verification(unittest.TestCase):
    def verdict(self, candidate: str) -> bool:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            task(work)
            (work / "candidate.c").write_text(candidate)
            return t.check(work)[0]

    def test_the_original_matches(self):
        self.assertTrue(self.verdict(ORIGINAL))

    def test_look_alikes_do_not(self):
        for name, wrong in {
            "another function called": ORIGINAL.replace("alpha", "beta"),
            "another global": ORIGINAL.replace("table", "other"),
            "another offset into it": ORIGINAL.replace("table[2]", "table[3]"),
            "another constant in the literal pool": ORIGINAL.replace("0x12345678", "0x12345679"),
            "another immediate": ORIGINAL.replace("x + 1", "x + 2"),
            "wrong symbol name": ORIGINAL.replace("int f(", "int g("),
        }.items():
            with self.subTest(name):
                self.assertFalse(self.verdict(wrong))

    def test_hostile_bundles_are_refused(self):
        for flag in ("-fplugin=x.so", "-include", "@args", "-B/tmp", "-Wl,-x", "-I/", "-specs=x"):
            with self.subTest(flag), self.assertRaises(t.TaskError):
                t.check_flags([flag])
        for source in ('#include "secrets.h"', "#include </etc/passwd>", "  #  include \\\n\"x\"", '#embed "x"',
                       '__asm__(".incbin \\"x\\"");', '_Pragma("x")', '__asm(".inc" "bin");', "%:include \"x\""):
            with self.subTest(source), self.assertRaises(t.TaskError):
                t.check_source(source, "test")


if __name__ == "__main__":
    unittest.main()
