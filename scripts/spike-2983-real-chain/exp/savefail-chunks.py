"""Predict VS Code's save-conflict fallback for the large500 runs.

Model: designIQ's pull applies one replace of the changed middle (live-binding.ts pull);
VS Code's piece tree splits an insert longer than 65535 into 65535-char buffers
(createNewPieces); TextModelSnapshot joins pieces until >= 64*1024 chars per read;
peekBufferForWriting buffers at most 3 reads, else the fallback throws "File Modified Since".
"""
import re
import sys

BASE = sys.argv[1] if len(sys.argv) > 1 else "."  # folder with large500.original.bpmn and out/large500.ours.bpmn
SPLIT = 65535
JOIN = 64 * 1024


def diff_region(prev, nxt):
    start = 0
    shorter = min(len(prev), len(nxt))
    while start < shorter and prev[start] == nxt[start]:
        start += 1
    end_prev, end_next = len(prev), len(nxt)
    while end_prev > start and end_next > start and prev[end_prev - 1] == nxt[end_next - 1]:
        end_prev -= 1
        end_next -= 1
    return start, end_prev, end_next


def replace(pieces, start, end, insert_len):
    out, offset = [], 0
    inserted = False
    for length in pieces:
        piece_start, piece_end = offset, offset + length
        offset = piece_end
        if piece_end <= start or piece_start >= end:
            if piece_start >= end and not inserted:
                out.extend(new_pieces(insert_len))
                inserted = True
            out.append(length)
            continue
        if piece_start < start:
            out.append(start - piece_start)
        if not inserted:
            out.extend(new_pieces(insert_len))
            inserted = True
        if piece_end > end:
            out.append(piece_end - end)
    if not inserted:
        out.extend(new_pieces(insert_len))
    return [length for length in out if length > 0]


def new_pieces(length):
    result = []
    while length > SPLIT:
        result.append(SPLIT)
        length -= SPLIT
    if length:
        result.append(length)
    return result


def snapshot_reads(pieces):
    reads, total = 0, 0
    for length in pieces:
        total += length
        if total >= JOIN:
            reads += 1
            total = 0
    return reads + (1 if total else 0)


def set_name(text, element_id, add):
    pattern = re.compile(r'(id="%s"[^>]*?name=")([^"]*)(")' % re.escape(element_id))
    return pattern.sub(lambda m: m.group(1) + m.group(2) + add + m.group(3), text, count=1)


def span(text, at):
    first = text.index(' name="') + 7
    second = text.index(' x="', at) + 4
    return text[:first] + "!" + text[first:second] + "1" + text[second:]


def run(label, steps):
    original = open(f"{BASE}/large500.original.bpmn").read()
    text, pieces, resolved_size = original, [len(original)], len(original)
    print(label)
    for kind, arg in steps:
        if kind == "rename":
            nxt = set_name(text, "svc_0_3", arg)
        elif kind == "source":
            nxt = original
        elif kind == "text":
            nxt = open(arg).read()
        elif kind == "everyLine":
            nxt = text.replace("\n", " \n")
        elif kind == "span":
            nxt = span(text, arg)
        start, end_prev, end_next = diff_region(text, nxt)
        pieces = replace(pieces, start, end_prev, end_next - start)
        text = nxt
        reads = snapshot_reads(pieces)
        fallback = len(text) != resolved_size
        saves = (not fallback) or reads <= 3
        if saves:
            resolved_size = len(text)
        print(f"  {kind:9} {str(arg):28.28} size {len(text):6} pieces {len(pieces):3} reads {reads} "
              f"fallback {'yes' if fallback else 'no '} -> {'saves' if saves else 'FAILS'}")


ours = f"{BASE}/out/large500.ours.bpmn"
for at in (30000, 64000, 70000, 135000, 140000, 200000, 270000):
    run(f"span {at}", [("span", at), ("rename", "X")])
run("who-2 plain editor, peer writes our serialization", [("text", ours), ("rename", "X"), ("source", None), ("rename", "Y")])
run("who-3 plain editor, space before every line break", [("everyLine", None), ("rename", "X"), ("source", None), ("rename", "Y")])
run("ourwrite (our first write approximated by our serialization)", [("text", ours), ("rename", "X"), ("rename", "Y"), ("source", None), ("rename", "Z")])
sys.exit(0)
