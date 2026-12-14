#!/usr/bin/env python3
"""Converts an HTML doc into a content-only Markdown doc that the shared kit renders.
Usage: html-to-doc-md.py in.html > out.md

Kit building blocks map one to one. Older one-off layouts are reduced to the same blocks:
boxes and cards become plain paragraphs, callout-like boxes (note/warn/risk/tip...) become
> [!NOTE] / > [!WARNING], tag pills become bold labels, a Mermaid diagram anywhere becomes a
mermaid fence, a navigation menu is dropped (the kit's section rail replaces it). Images and
SVG figures are kept as HTML. Math is kept exactly as written.
"""
import sys, re, html
from html.parser import HTMLParser

VOID = {'br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'source', 'wbr'}
BLOCK_TAGS = {'p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'figure', 'ul', 'ol', 'dl',
              'table', 'pre', 'blockquote', 'details', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'nav', 'svg', 'img'}
WARN = re.compile(r'warn|risk|danger|caution|\bbad\b|\bgap\b|alert|error|pitfall|mistake|wrong', re.I)
NOTE = re.compile(r'\b(note|tip|callout|info|hint|insight|aside|said|mine|how|why|takeaway|important|tldr|highlight)\b', re.I)

class Node:
    def __init__(self, tag, attrs=None, parent=None):
        self.tag, self.attrs, self.parent, self.kids = tag, dict(attrs or []), parent, []
    def cls(self): return (self.attrs.get('class') or '').split()

class Tree(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node('#root'); self.cur = self.root
    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.cur); self.cur.kids.append(n)
        if tag not in VOID: self.cur = n
    def handle_startendtag(self, tag, attrs):
        self.cur.kids.append(Node(tag, attrs, self.cur))
    def handle_endtag(self, tag):
        n = self.cur
        while n is not self.root and n.tag != tag: n = n.parent
        if n is not self.root: self.cur = n.parent
    def handle_data(self, data):
        # one run of text can arrive in several pieces; keep it whole so a formula is never split
        if self.cur.kids and isinstance(self.cur.kids[-1], str): self.cur.kids[-1] += data
        else: self.cur.kids.append(data)

el = lambda k: not isinstance(k, str)

def walk(n):
    if isinstance(n, str): return
    for k in n.kids:
        yield k
        yield from walk(k)

KIT_COLOR = [(r'bad|warn|risk|red|danger|err|find|alert', '--warn'), (r'accent|link|blue|primary|brand|hi', '--accent'),
             (r'muted|dim|sub|grey|gray|soft|faint|2$|-2|secondary', '--muted'), (r'line|border|rule|grid|edge|stroke', '--rule'),
             (r'^b-|bg|fill|panel|card|surface|tint|chip|box|pay|code', '--tint'), (r'fg|ink|text|body|fore|primary-text|^c$', '--ink')]
def kit_var(m):
    name = m.group(1)
    for pat, kit in KIT_COLOR:
        if re.search(pat, name, re.I): return f'var({kit})'
    return 'currentColor'
def kit_colors(s): return re.sub(r'var\(\s*--([\w-]+)\s*(?:,[^)]*)?\)', kit_var, s)

def raw(n):
    if el(n) and n.tag == 'svg': return kit_colors(raw_(n))
    return raw_(n)
def raw_(n):
    if isinstance(n, str): return html.escape(n, quote=False)
    a = ''.join(f' {k}="{html.escape(v or "", quote=True)}"' for k, v in n.attrs.items())
    if n.tag in VOID: return f'<{n.tag}{a}>'
    if n.tag == 'style': return f'<style{a}>' + ''.join(k if isinstance(k, str) else raw_(k) for k in n.kids) + '</style>'
    return f'<{n.tag}{a}>' + ''.join(raw_(k) for k in n.kids) + f'</{n.tag}>'

def text(n):
    if isinstance(n, str): return n
    if n.tag in ('script', 'style'): return ''
    return ''.join(text(k) for k in n.kids)

def ancestors(n):
    p = n.parent
    while p is not None:
        yield p; p = p.parent

MERMAID_START = re.compile(r'^\s*(%%\{[\s\S]*?\}%%\s*)?(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|gantt|pie|mindmap|timeline|journey|quadrantChart|gitGraph|block-beta|sankey-beta|xychart-beta)\b')
def is_mermaid(n):
    if not el(n): return False
    if any('mermaid' in c or c in ('mmsrc', 'mm-src') for c in n.cls()): return n.tag != 'div' or not any(el(k) and k.tag in ('pre', 'svg') for k in n.kids)
    return n.tag in ('pre', 'div') and not any(el(k) and k.tag not in ('br', 'b', 'i', 'span', 'code') for k in n.kids) and bool(MERMAID_START.match(text(n)))
def mermaid_src(n):
    if isinstance(n, str): return n
    if n.tag == 'br': return '<br/>'
    return ''.join(mermaid_src(k) for k in n.kids)
def squash(s): return re.sub(r'\s+', ' ', s).strip()
MATH = re.compile(r'(\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$)')
def outside_math(s, fn):
    # apply fn to the text between formulas only; formulas stay exactly as written
    parts = MATH.split(s)
    return ''.join(fn(x) if i % 2 == 0 else x for i, x in enumerate(parts))
def esc_text(s): return outside_math(s, lambda x: x.replace('&', '&amp;').replace('<', '&lt;'))
def safe_start(s):
    # text that begins like Markdown syntax ("10. Question", "- note", "# tag", "> x") must stay text
    if re.match(r'^\d+[.)]\s', s): return re.sub(r'^(\d+)([.)])', r'\1\\\2', s)
    if re.match(r'^([-+*>]\s|#)', s): return '\\' + s
    return s

def inline(n):
    if isinstance(n, str): return esc_text(re.sub(r'\s+', ' ', n))   # text like "<batch>" stays text; formulas untouched
    t = n.tag
    if t in ('script', 'style', 'button', 'nav'): return ''
    body = inner(n)
    if t in ('strong', 'b'): return f'**{body.strip()}**' if body.strip() else ''
    if t in ('em', 'i', 'cite', 'dfn'): return f'*{body.strip()}*' if body.strip() else ''
    if t in ('code', 'kbd', 'samp', 'tt'): return '`' + text(n).replace('`', "'") + '`'
    if t == 'a': return f'[{body.strip()}]({n.attrs.get("href", "")})' if n.attrs.get('href') and body.strip() else body
    if t == 'br': return '<br>'
    if t in ('img', 'svg', 'sub', 'sup', 'math'): return raw(n)   # MathML stays as written; browsers draw it
    if t == 'span' and any(c in ('tag', 'pill', 'badge', 'chip', 'label') or c.startswith(('tag', 'pill', 'badge')) for c in n.cls()):
        return f'**{body.strip()}**' if body.strip() else ''
    # span, div, small, abbr, … : keep the words, drop the styling. The spaces stop a styled label or
    # number from gluing onto the next word ("1" + "Title" → "1 Title", not "1Title").
    return ' ' + body + ' '

def inner(n): return ''.join(inline(k) for k in n.kids)
def cell(n):
    # several lines in one cell (divs, paragraphs, list items) keep a line break between them
    parts = [squash(inner(k)) if el(k) and k.tag in ('div', 'p', 'li', 'ul', 'ol') else squash(inline(k)) for k in n.kids]
    joined = ''
    for k, part in zip(n.kids, parts):
        if not part: continue
        block_like = el(k) and k.tag in ('div', 'p', 'li', 'ul', 'ol')
        joined += ('<br>' if block_like and joined else ' ') + part
    return outside_math(squash(joined), lambda x: x.replace('|', '\\|')) or ' '

def table(t):
    rows = [r for r in walk(t) if el(r) and r.tag == 'tr']
    if not rows: return ''
    cells = lambda r: [c for c in r.kids if el(c) and c.tag in ('th', 'td')]
    head = cells(rows[0])
    width = max(len(cells(r)) for r in rows)
    pad = lambda cs: cs + [' '] * (width - len(cs))
    out = ['| ' + ' | '.join(pad([cell(c) for c in head])) + ' |']
    def num(i):
        col = [cells(r)[i] for r in rows[1:] if len(cells(r)) > i]
        if any('num' in c.cls() for c in col + head[i:i + 1]): return True
        vals = [text(c).strip() for c in col if text(c).strip()]
        return bool(vals) and all(re.fullmatch(r'[≈~<>±+\-−$€£]*\s*[\d.,]+\s*(%|x|×|[kKMBG]B?|ms|s|h|min|MW|kW)?', v) for v in vals)
    out.append('| ' + ' | '.join('---:' if num(i) else '---' for i in range(width)) + ' |')
    for r in rows[1:]:
        out.append('| ' + ' | '.join(pad([cell(c) for c in cells(r)])) + ' |')
    return '\n'.join(out)

def lst(n, depth=0):
    out, i = [], int(n.attrs.get('start') or 1)
    for li in n.kids:
        if not el(li) or li.tag != 'li': continue
        mark = f'{i}.' if n.tag == 'ol' else '-'; i += 1
        ind = '   ' * depth
        parts, subs = [], []
        for k in li.kids:
            if el(k) and k.tag in ('ul', 'ol'): subs.append(lst(k, depth + 1))
            elif el(k) and k.tag in ('p', 'div'): parts.append(inner(k).strip())
            elif el(k) and k.tag in ('pre', 'table', 'figure') or is_mermaid(k):
                subs.append('\n'.join(ind + '   ' + l if l else '' for l in block(k).split('\n')))
            else: parts.append(inline(k))
        out.append(f'{ind}{mark} ' + safe_start(squash(' '.join(p for p in parts if p.strip()))))
        out.extend(subs)
    return '\n'.join(out)

def callout(n, kind):
    content = blocks(n.kids)
    if not content.strip(): return ''
    return f'> [!{kind}]\n' + '\n'.join('> ' + l if l else '>' for l in content.split('\n'))

def has_blocks(n): return any(el(k) and (k.tag in BLOCK_TAGS or is_mermaid(k)) for k in n.kids)

def block(n):
    if isinstance(n, str): return esc_text(squash(n))
    t, c = n.tag, ' '.join(n.cls())
    if t in ('script', 'style', 'nav', 'button', 'az-annotate', 'template', 'noscript', 'link', 'meta', 'title'): return ''
    if 'toc' in n.cls(): return ''
    if is_mermaid(n): return f'```mermaid\n{mermaid_src(n).strip()}\n```'
    if t in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6'):
        return '#' * {'h1': 2, 'h2': 2, 'h3': 3}.get(t, 4) + ' ' + squash(inner(n))
    if t == 'p': return safe_start(squash(inner(n)))
    if t in ('ul', 'ol'): return lst(n)
    if t == 'dl':
        out, term = [], None
        # dt/dd may sit inside wrapper divs: take them in order, but not from a nested list
        for k in [x for x in walk(n) if el(x) and x.tag in ('dt', 'dd') and next((a for a in ancestors(x) if a.tag == 'dl'), None) is n]:
            if el(k) and k.tag == 'dt': term = squash(inner(k))
            elif el(k) and k.tag == 'dd':
                out.append(f'- **{term}** {squash(inner(k))}' if term else '- ' + squash(inner(k))); term = None
        return '\n'.join(out)
    if t == 'pre':
        code = n.kids[0] if len(n.kids) == 1 and el(n.kids[0]) and n.kids[0].tag == 'code' else n
        lang = next((x[9:] for x in (code.cls() if el(code) else []) if x.startswith('language-')), '')
        body = text(code).rstrip('\n')
        fence = '````' if '```' in body else '```'
        return f'{fence}{lang}\n{body}\n{fence}'
    if t == 'table': return table(n)
    if t == 'blockquote':
        content = blocks(n.kids)
        return '\n'.join('> ' + l if l else '>' for l in content.split('\n'))
    if t in ('img', 'svg', 'math'): return raw(n)
    if t == 'hr': return '---'
    if t == 'figure':
        cap = next((k for k in n.kids if el(k) and k.tag == 'figcaption'), None)
        body = blocks([k for k in n.kids if k is not cap])
        return body + (f'\n*{squash(inner(cap))}*' if cap and inner(cap).strip() else '')
    if t == 'details':
        summ = next((k for k in n.kids if el(k) and k.tag == 'summary'), None)
        content = blocks([k for k in n.kids if k is not summ])
        return f'<details>\n<summary>{squash(inner(summ)) if summ else "More"}</summary>\n\n{content}\n\n</details>'
    contains_table = any(el(k) and k.tag == 'table' for k in walk(n))
    if t == 'aside' or (t in ('div', 'section') and (WARN.search(c) or NOTE.search(c)) and not contains_table):
        kind = 'WARNING' if WARN.search(c) else 'NOTE'
        return callout(n, kind)
    if has_blocks(n): return blocks(n.kids)
    return squash(inner(n))

def blocks(kids):
    out, run = [], []
    def flush():
        s = squash(''.join(run))
        if s: out.append(s)
        run.clear()
    for k in kids:
        if isinstance(k, str) or (k.tag not in BLOCK_TAGS and not is_mermaid(k) and k.tag != 'details'
                                  and not (k.tag in ('span', 'center', 'form') and has_blocks(k))):
            run.append(inline(k)); continue
        flush()
        b = block(k)
        if b: out.append(b)
    flush()
    return '\n\n'.join(out)

def convert(src):
    tree = Tree(); tree.feed(src)
    nodes = [k for k in walk(tree.root) if el(k)]
    main = next((k for k in nodes if k.tag == 'main'), None) or next((k for k in nodes if k.tag == 'article'), None) \
        or next((k for k in nodes if 'wrap' in k.cls()), None) or next((k for k in nodes if k.tag == 'body'), tree.root)
    h1 = next((k for k in walk(main) if el(k) and k.tag == 'h1'), None)
    title = squash(text(h1)) if h1 else ''
    if not title:
        tt = next((k for k in nodes if k.tag == 'title'), None)
        title = squash(text(tt)) if tt else 'Untitled'
    meta_p = next((k for k in walk(main) if el(k) and k.tag == 'p' and 'meta' in k.cls()), None)
    chips_only = meta_p is not None and all((isinstance(k, str) and not k.strip(' \n\t·•|—-')) or (el(k) and k.tag == 'span') for k in meta_p.kids)
    meta = [squash(text(s)) for s in meta_p.kids if el(s) and text(s).strip()] if chips_only else []
    if h1 is not None: h1.parent.kids.remove(h1)
    if meta_p is not None and meta: meta_p.parent.kids.remove(meta_p)
    body = re.sub(r'\n{3,}', '\n\n', blocks(main.kids)).strip()
    fm = ['---', 'title: ' + title]
    if meta: fm.append('date: ' + meta[0])
    if len(meta) > 1: fm.append('sources: ' + ' · '.join(meta[1:]))
    fm.append('---')
    return '\n'.join(fm) + '\n\n' + body + '\n'

if __name__ == '__main__':
    sys.stdout.write(convert(open(sys.argv[1], encoding='utf-8', errors='replace').read()))
