"""Lightweight stdlib-only sanity checks for the static frontend assets in site/."""

from __future__ import annotations

import pathlib
import re
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
SITE_JS_DIR = REPO_ROOT / "site" / "js"
SITE_CSS_PATH = REPO_ROOT / "site" / "css" / "styles.css"


class FrontendSanityTests(unittest.TestCase):
    def test_js_modules_balanced_and_imports_match_exports(self) -> None:
        js_files = sorted(SITE_JS_DIR.glob("*.js"))
        self.assertGreaterEqual(len(js_files), 7)
        exports: dict[str, set[str]] = {}

        for path in js_files:
            src = path.read_text(encoding="utf-8")
            exports[path.name] = set(
                re.findall(
                    r"export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)",
                    src,
                )
            )
            # Lexical delimiter balance check (handles comments, strings, regexes, templates)
            i, n = 0, len(src)
            stack: list[tuple[str, int, bool]] = []
            modes = ["code"]
            in_line = False
            in_block = False
            in_regex = False
            in_regex_cls = False
            quote: str | None = None
            last_sig = ""
            line = 1
            while i < n:
                ch = src[i]
                nxt = src[i + 1] if i + 1 < n else ""
                if ch == "\n":
                    line += 1
                if in_line:
                    if ch == "\n":
                        in_line = False
                elif in_block:
                    if ch == "*" and nxt == "/":
                        in_block = False
                        i += 1
                elif in_regex:
                    if ch == "\\":
                        i += 1
                    elif ch == "[":
                        in_regex_cls = True
                    elif ch == "]":
                        in_regex_cls = False
                    elif ch == "/" and not in_regex_cls:
                        in_regex = False
                        last_sig = ")"
                elif quote:
                    if ch == "\\":
                        i += 1
                    elif ch == quote:
                        quote = None
                        last_sig = ")"
                elif modes[-1] == "tpl":
                    if ch == "\\":
                        i += 1
                    elif ch == "`":
                        modes.pop()
                        last_sig = ")"
                    elif ch == "$" and nxt == "{":
                        modes.append("code")
                        stack.append(("{", line, True))
                        last_sig = "{"
                        i += 1
                else:
                    if ch == "/" and nxt == "/":
                        in_line = True
                        i += 1
                    elif ch == "/" and nxt == "*":
                        in_block = True
                        i += 1
                    elif ch == "/" and last_sig in (
                        "", "(", "[", "{", ",", "=", ":", ";", "!", "&", "|", "?", "+", "-", "*", "%", "^", "~", "<", ">"
                    ):
                        in_regex = True
                    elif ch in ('"', "'"):
                        quote = ch
                    elif ch == "`":
                        modes.append("tpl")
                    elif ch in "([{":
                        stack.append((ch, line, False))
                        last_sig = ch
                    elif ch in ")]}":
                        expected = {")": "(", "]": "[", "}": "{"}[ch]
                        self.assertTrue(
                            stack and stack[-1][0] == expected,
                            f"Unmatched {ch!r} in {path.name}:{line}",
                        )
                        _, _, is_tpl_expr = stack.pop()
                        last_sig = ch
                        if is_tpl_expr:
                            modes.pop()
                    elif not ch.isspace():
                        last_sig = ch
                i += 1
            self.assertEqual(stack, [], f"Unclosed delimiters in {path.name}")
            self.assertIsNone(quote, f"Unclosed string in {path.name}")
            self.assertEqual(modes, ["code"], f"Unclosed template literal in {path.name}")

        for path in js_files:
            src = path.read_text(encoding="utf-8")
            for m in re.finditer(r'import\s*\{([^}]+)\}\s*from\s*"\./([^"]+)"', src):
                names = [
                    x.strip().split(" as ")[0].strip()
                    for x in m.group(1).split(",")
                    if x.strip()
                ]
                target = m.group(2)
                missing = [nm for nm in names if nm not in exports.get(target, set())]
                self.assertEqual(
                    missing,
                    [],
                    f"{path.name} imports missing symbols from {target}: {missing}",
                )

    def test_maplibre_zoom_not_nested_inside_case(self) -> None:
        src = (SITE_JS_DIR / "layers.js").read_text(encoding="utf-8")
        # MapLibre requires ["zoom"] to be an input to a top-level interpolate/step, never inside ["case", ...]
        bad = re.findall(r'\[\s*"case"[^\]]*\[\s*"interpolate"[^\]]*\[\s*"zoom"\s*\]', src, re.DOTALL)
        self.assertEqual(bad, [], "MapLibre forbids nesting interpolate(['zoom']) inside ['case', ...]")

    def test_schematic_build_layout_defines_fmbuses(self) -> None:
        src = (SITE_JS_DIR / "schematic.js").read_text(encoding="utf-8")
        idx_ic = src.index("const fmIcBus = flowModel?.ic_bus")
        window = src[idx_ic - 120 : idx_ic + 180]
        self.assertIn("const fmBuses =", window)

    def test_css_braces_balanced(self) -> None:
        css = SITE_CSS_PATH.read_text(encoding="utf-8")
        self.assertEqual(css.count("{"), css.count("}"))


if __name__ == "__main__":
    unittest.main()
