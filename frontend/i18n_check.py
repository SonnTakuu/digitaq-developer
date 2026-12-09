"""NWEB 字典校验（build.py 构建 nweb.html 前调用；也可单独跑：python3 i18n_check.py）。
检查：
 1. dict/en.json、zh.json、ja.json 都能解析，没有重复键；
 2. 三份的键集合完全一致；
 3. 每个键在三种语言里的 {变量} 名一致；
 4. 复数键成对：有 x.one 就要有 x.other，反之亦然；
 5. 模板里引用的每个键都存在：t("…")、K("…")、data-t="…"、data-ta="属性:…"、data-toast="…"；
    t("前缀."+变量) 这种拼出来的键，要求字典里至少有一个键以这个前缀开头；
 6. 模板（去掉注释、/*@data*/…/*@end*/ 假数据块）里不应再有中日文字符；确实要留的行写 @cjk-ok 并说明。
 7. 词典和模板不再使用 GLOSSARY 第五节的旧用词（含旧演示文案）；
 8. 后端拼的句子（动态记录、通知、卡片）同样不用旧词、不露内部英文词：见 backend_words_check.py（在这里一起跑）。
有错误就打印清单并以非零退出（构建失败）。没被引用的键只提示，不算错。"""
import json, re, sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
LANGS = ["en", "zh", "ja"]
CJK = re.compile(r"[぀-ヿ㐀-䶿一-鿿豈-﫿！-｠　-〿]")
VAR = re.compile(r"\{([\w.]+)\}")
# GLOSSARY §2、§5；保留中性的「排队」数量用词及工单栏名「进行中」。
OLD_ZH = re.compile(r"等你|在做|卡住|试手感|下趟车|车道|到你手上|做完|你不在时|你不在的这段时间|打回|发车|合车|已接单|还没接|没跑满|跑满|都在动|你刚说的|等了\s|等\s*App\s*包|你在等的|PM\s*在排|出事的|还估不出|晚了|排着队|没有要你回")
OLD_LABEL = re.compile(r"\b(?:Canary|Proto)\b|\b(?:waiting (?:on|for) you|left for you|I['’]m stuck)\b|あなた待ち|あなたを待って", re.I)
# Catch the whole role status as well as literal demo labels, without matching explanatory sentences.
OLD_ROLE_STATUS = re.compile(r"^等\s*(?:\{who\}|PM)$")

def load():
    D, errs = {}, []
    for l in LANGS:
        p = os.path.join(HERE, "dict", l + ".json")
        def hook(pairs, l=l):
            seen = {}
            for k, v in pairs:
                if k in seen: errs.append(f"[{l}] 重复的键: {k}")
                seen[k] = v
            return seen
        try:
            D[l] = json.load(open(p, encoding="utf-8"), object_pairs_hook=hook)
        except Exception as e:
            errs.append(f"[{l}] {p} 解析失败: {e}"); D[l] = {}
    brand_terms(D, errs)
    return D, errs

def brand_terms(D, errs):
    """品牌用语（素材库 web/brand-terms.json 的镜像 kit/brand-terms.json，tools/brand_terms.py sync 取入）：
    brand.* 键并进三份字典（en、ja 没写的回落 zh），再把字典里的 {brand.…} 换成实际文字。改叫法去素材库改。"""
    p = os.path.join(HERE, "kit", "brand-terms.json")
    try: terms = json.load(open(p, encoding="utf-8"))["terms"]
    except Exception as e: errs.append(f"品牌用语 {p} 读不了: {e}"); return
    for l in LANGS:
        if l not in D: continue
        B = {"brand." + k: (v.get(l) or v.get("zh")) for k, v in terms.items()}
        for k, v in B.items():
            if k in D[l] and D[l][k] != v: errs.append(f"[{l}] 字典里不要另写品牌键: {k}")
            D[l][k] = v
        def sub(m, l=l, B=B):
            if m.group(1) not in B: errs.append(f"[{l}] 没有这个品牌键: {m.group(1)}"); return m.group(0)
            return B[m.group(1)]
        for k, v in list(D[l].items()):
            if isinstance(v, str) and "{brand." in v: D[l][k] = re.sub(r"\{(brand\.[\w.]+)\}", sub, v)

def blank(m):  # 换成同样多的换行，保持行号
    return re.sub(r"[^\n]", " ", m.group(0))

def check(tpl):
    D, errs = load()
    warns = []
    for l in LANGS:
        for k, value in D[l].items():
            hit = OLD_ZH.search(value) or OLD_LABEL.search(value) or OLD_ROLE_STATUS.fullmatch(value)
            if hit or (l == 'en' and value == 'For You' and k.startswith(('cb.', 'pj.', 'rvp.'))):
                errs.append(f"[{l}] 旧用词: {k} → {hit.group() if hit else value}")
    for i, line in enumerate(tpl.splitlines(), 1):
        if hit := OLD_ZH.search(line):
            errs.append(f"模板第 {i} 行旧用词: {hit.group()}")
    keys = {l: set(D[l]) for l in LANGS}
    allk = set().union(*keys.values())
    for l in LANGS:
        miss = sorted(allk - keys[l])
        for k in miss: errs.append(f"[{l}] 缺键: {k}（其他语言有）")
    for k in sorted(allk):
        vs = {l: set(VAR.findall(D[l][k])) for l in LANGS if k in D[l]}
        if len({frozenset(v) for v in vs.values()}) > 1:
            errs.append(f"变量不一致: {k} → " + "; ".join(f"{l}:{sorted(v)}" for l, v in vs.items()))
        if k.endswith(".one") and k[:-4] + ".other" not in allk: errs.append(f"复数缺 .other: {k}")
        if k.endswith(".other") and k[:-6] + ".one" not in allk: errs.append(f"复数缺 .one: {k}")
        for l in LANGS:
            if k in D[l] and not str(D[l][k]).strip(): errs.append(f"[{l}] 空文案: {k}")
    # 模板引用
    used, prefixes = set(), set()
    code = re.sub(r"/\*.*?\*/", blank, tpl, flags=re.S)
    tpl0, tpl = tpl, code
    for m in re.finditer(r'\b[tK]\(\s*"([A-Za-z][\w.]*)"\s*[,)]', tpl): used.add(m.group(1))
    for m in re.finditer(r'\bt\(\s*"([A-Za-z][\w.]*\.)"\s*\+', tpl): prefixes.add(m.group(1))
    for m in re.finditer(r'\bt\(([^()]*?)\?\s*"([A-Za-z][\w.]*)"\s*:\s*"([A-Za-z][\w.]*)"', tpl): used.update([m.group(2), m.group(3)])
    for m in re.finditer(r'data-t="([^"]+)"', tpl): used.add(m.group(1))
    for m in re.finditer(r'data-toast="([^"]+)"', tpl): used.add(m.group(1))
    for m in re.finditer(r'data-ta="([^"]+)"', tpl):
        for part in m.group(1).split(";"):
            if ":" in part: used.add(part.split(":", 1)[1])
    def exists(k): return k in keys["en"] or (k + ".other") in keys["en"]
    for k in sorted(used):
        if k.startswith("svc."): 
            if k not in keys["en"]: errs.append(f"模板用到不存在的服务名键: {k}")
            continue
        if not exists(k): errs.append(f"模板用到的键不存在: {k}")
    for p in sorted(prefixes):
        if not any(k.startswith(p) for k in keys["en"]): errs.append(f"模板拼接的键前缀在字典里一个也没有: {p}")
    unused = sorted(k for k in keys["en"] if not (k in used or any(k.startswith(p) for p in prefixes)
                    or re.sub(r"\.(one|other)$", "", k) in used or k.startswith("svc.")))
    if unused: warns.append(f"字典里没被模板直接引用的键 {len(unused)} 个（可能经变量拼接使用）: " + ", ".join(unused[:30]) + (" …" if len(unused) > 30 else ""))
    # 残留中日文
    tpl = tpl0
    src = tpl
    src = re.sub(r"/\*@data\*/.*?/\*@end\*/", blank, src, flags=re.S)
    src = re.sub(r"/\*.*?\*/", blank, src, flags=re.S)
    src = re.sub(r"<!--.*?-->", blank, src, flags=re.S)
    raw = tpl.split("\n")
    for i, line in enumerate(src.split("\n"), 1):
        if CJK.search(line) and "@cjk-ok" not in raw[i - 1]:
            for m in CJK.finditer(line):
                a = max(0, m.start() - 30); errs.append(f"残留中日文 第 {i} 行: …{line[a:m.start()+30].strip()}…"); break
    return D, errs, warns

import pages_inline


def main(tpl_path=os.path.join(HERE, "nweb.tpl.html")):
    D, errs, warns = check(pages_inline.read_template(tpl_path))
    import backend_words_check
    berrs, nfiles = backend_words_check.check()
    errs += ["后端句子 " + e for e in berrs]
    for w in warns: print("i18n 提示:", w)
    if errs:
        print(f"i18n 校验失败，{len(errs)} 处：", file=sys.stderr)
        for e in errs: print("  - " + e, file=sys.stderr)
        sys.exit(1)
    print(f"i18n OK: {len(D['en'])} 个键 × {len(LANGS)} 种语言；后端句子 {nfiles} 个源文件")
    return D

if __name__ == "__main__":
    main(*sys.argv[1:])
