"""后端句子的旧用词检查（T-193；也由 i18n_check.py 一起跑）：python3 backend_words_check.py
i18n_check 只查词典和页面模板；动态记录、通知、卡片里有一部分句子是后端拼的。这里扫后端源码
（server/、modules/*/server/ 下的 .mjs，测试除外）里**含中日文的字符串字面量**（含模板字符串），报：
 1. 《用词与图标》第二、五节的旧用词（清单与 i18n_check.OLD_ZH / OLD_LABEL 同一份）；
 2. 「等某人」的状态说法：改成等…、等产品负责人、等 PM、等开发、等运维、等审查；
 3. 夹在中文句子里的内部英文词：Owner、held、pending、withdrawn、answered、lane、Canary、Proto。
注释不查；SQL 语句（SELECT/INSERT/UPDATE/DELETE 开头）不查；确实要留的行写 @words-ok 并说明。
有命中就打印清单并以非零退出。"""
import glob, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from i18n_check import OLD_ZH, OLD_LABEL  # noqa: E402  一份旧词清单

CJK = re.compile(r"[぀-ヿ㐀-䶿一-鿿豈-﫿！-｠]")
WAIT_WHO = re.compile(r"改成等|改为等|等\s*(?:产品负责人|PM|开发|运维|审查|你)")
ENG = re.compile(r"(?<![A-Za-z_])(?:Owner|owner|held|pending|withdrawn|answered|lane|Canary|Proto|canary|proto)(?![A-Za-z_])")
SQL = re.compile(r"^[`'\"]\s*(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|WITH)\b", re.I)


def blank(text):
    return re.sub(r"[^\n]", " ", text)


def literals(src):
    """[(行号, 字面量)]；跳过注释。模板字符串里 ${…} 的表达式递归扫描（里面的字符串单独算），
    字面量本身只留文字部分。正则字面量按「/ 前是运算符」粗略识别并跳过，避免把 /…'…/ 当成字符串。"""
    out, n = [], len(src)

    def code(i, stop_brace):
        prev, depth = "", 0
        while i < n:
            c = src[i]
            if src.startswith("//", i):
                j = src.find("\n", i); i = n if j < 0 else j; continue
            if src.startswith("/*", i):
                j = src.find("*/", i + 2); i = n if j < 0 else j + 2; continue
            if c == "/" and (prev == "" or prev in "(,=:[!&|?{};+-*%<>~^"):
                j, cls = i + 1, False
                while j < n and src[j] != "\n":
                    if src[j] == "\\": j += 2; continue
                    if src[j] == "[": cls = True
                    elif src[j] == "]": cls = False
                    elif src[j] == "/" and not cls: break
                    j += 1
                i = j + 1; prev = "/"; continue
            if c in "'\"":
                j = i + 1
                while j < n and src[j] != c and src[j] != "\n":
                    j += 2 if src[j] == "\\" else 1
                out.append((src.count("\n", 0, i) + 1, src[i:j + 1])); i = j + 1; prev = c; continue
            if c == "`":
                i = template(i); prev = "`"; continue
            if c == "{": depth += 1
            elif c == "}":
                if stop_brace and depth == 0: return i + 1
                depth -= 1
            if not c.isspace(): prev = c
            i += 1
        return i

    def template(i):
        start, j, text = i, i + 1, ["`"]
        while j < n and src[j] != "`":
            if src[j] == "\\": text.append(src[j:j + 2]); j += 2; continue
            if src.startswith("${", j):
                text.append("${…}"); j = code(j + 2, True); continue
            text.append(src[j]); j += 1
        text.append("`")
        out.append((src.count("\n", 0, start) + 1, "".join(text)))
        return j + 1

    code(0, False)
    return out


def files():
    pats = ["server/**/*.mjs", "modules/*/server/**/*.mjs"]
    seen = sorted({p for pat in pats for p in glob.glob(os.path.join(ROOT, pat), recursive=True)})
    return [p for p in seen if os.sep + "tests" + os.sep not in p]


def check():
    errs, count = [], 0
    for path in files():
        src = open(path, encoding="utf-8").read()
        rows = src.split("\n")
        rel = os.path.relpath(path, ROOT)
        count += 1
        for ln, lit in literals(src):
            if not CJK.search(lit) or SQL.match(lit):
                continue
            if any("@words-ok" in rows[k] for k in range(ln - 1, min(len(rows), ln + lit.count("\n")))):
                continue
            for name, rx in (("旧用词", OLD_ZH), ("旧用词", OLD_LABEL), ("「等某人」说法", WAIT_WHO), ("内部英文词", ENG)):
                if m := rx.search(lit):
                    errs.append(f"{rel}:{ln} {name}「{m.group()}」: {lit[:80]}")
                    break
    return errs, count


def main():
    errs, count = check()
    if errs:
        print(f"后端句子旧用词检查失败，{len(errs)} 处：", file=sys.stderr)
        for e in errs: print("  - " + e, file=sys.stderr)
        sys.exit(1)
    print(f"后端句子 OK: {count} 个源文件")


if __name__ == "__main__":
    main()
