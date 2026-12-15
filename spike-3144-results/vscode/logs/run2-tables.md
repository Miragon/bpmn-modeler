windows: 14, failed: 0

## Setup

| size | env | run | open A ms | open B ms | A, B pid | workbench pid | A hidden: iframe style |
|---|---|---|---|---|---|---|---|
| 500 | current | 1 | 1416 | 1089 | 2699, 2699 | 2522 | display=inline visibility=hidden w=922 |
| 500 | import | 1 | 1749 | 990 | 3034, 3034 | 2858 | display=inline visibility=hidden w=922 |
| 2000 | current | 1 | 3081 | 1374 | 3361, 3361 | 3188 | display=inline visibility=hidden w=922 |
| 2000 | import | 1 | 3241 | 1299 | 3697, 3697 | 3520 | display=inline visibility=hidden w=922 |
| 500 | import | 2 | 1297 | 1010 | 4031, 4031 | 3854 | display=inline visibility=hidden w=922 |
| 500 | current | 2 | 1475 | 1140 | 4359, 4359 | 4186 | display=inline visibility=hidden w=922 |
| 2000 | import | 2 | 3305 | 1337 | 4696, 4696 | 4518 | display=inline visibility=hidden w=922 |
| 2000 | current | 2 | 3531 | 1355 | 5027, 5027 | 4850 | display=inline visibility=hidden w=922 |
| 500 | current | 3 | 1839 | 1212 | 5359, 5359 | 5183 | display=inline visibility=hidden w=922 |
| 500 | import | 3 | 2073 | 1345 | 5687, 5687 | 5512 | display=inline visibility=hidden w=922 |
| 2000 | current | 3 | 3890 | 1517 | 6018, 6018 | 5845 | display=inline visibility=hidden w=922 |
| 2000 | import | 3 | 3000 | 1550 | 6352, 6352 | 6175 | display=inline visibility=hidden w=922 |
| 500 | import | 1 long | 1365 | 1102 | 6685, 6685 | 6507 | display=inline visibility=hidden w=922 |
| 2000 | import | 1 long | 4332 | 1493 | 7018, 7018 | 6841 | display=inline visibility=hidden w=922 |

## B frame times (rAF deltas in B's page while B's canvas scrolls), per window

| size | condition | run | frames | fps | p50 ms | p95 ms | p99 ms | max ms | >50 ms | >250 ms | stuck s / total s | workbench max ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 500 | (i) no peer, window w/o env | 1 | 1815 | 59.8 | 16.7 | 16.8 | 16.8 | 116.7 | 1 | 0 | 0.1 / 30.3 | 66.7 |
| 500 | (i) no peer, window w/o env | 2 | 1816 | 59.8 | 16.7 | 16.7 | 16.8 | 133.3 | 1 | 0 | 0.1 / 30.4 | 83.4 |
| 500 | (i) no peer, window w/o env | 3 | 1819 | 59.8 | 16.7 | 16.8 | 16.8 | 133.3 | 1 | 0 | 0.1 / 30.4 | 100 |
| 500 | (i) no peer, window w/ env | 1 | 1815 | 59.7 | 16.7 | 16.7 | 16.8 | 150 | 1 | 0 | 0.1 / 30.4 | 100 |
| 500 | (i) no peer, window w/ env | 2 | 1813 | 59.7 | 16.7 | 16.7 | 16.8 | 150 | 1 | 0 | 0.1 / 30.3 | 83.4 |
| 500 | (i) no peer, window w/ env | 3 | 1814 | 59.7 | 16.7 | 16.8 | 16.8 | 166.8 | 1 | 0 | 0.2 / 30.4 | 99.9 |
| 500 | (ii) peer, current | 1 | 3603 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.0 | 16.8 |
| 500 | (ii) peer, current | 2 | 3604 | 60.0 | 16.7 | 16.8 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.1 | 16.8 |
| 500 | (ii) peer, current | 3 | 3603 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.0 | 16.8 |
| 500 | (iii) peer, import | 1 | 2074 | 34.4 | 16.7 | 50 | 283.4 | 400 | 103 | 52 | 27.2 / 60.2 | 16.8 |
| 500 | (iii) peer, import | 2 | 1853 | 30.9 | 16.7 | 66.7 | 433.3 | 683.3 | 101 | 72 | 30.3 / 60.0 | 16.8 |
| 500 | (iii) peer, import | 3 | 1994 | 33.2 | 16.7 | 50 | 316.7 | 400.1 | 99 | 80 | 27.9 / 60.0 | 16.8 |
| 2000 | (i) no peer, window w/o env | 1 | 1816 | 59.3 | 16.7 | 16.8 | 16.8 | 350.1 | 1 | 1 | 0.3 / 30.6 | 100 |
| 2000 | (i) no peer, window w/o env | 2 | 1819 | 59.3 | 16.7 | 16.8 | 16.8 | 383.4 | 1 | 1 | 0.4 / 30.7 | 100.1 |
| 2000 | (i) no peer, window w/o env | 3 | 1820 | 58.8 | 16.7 | 16.7 | 16.8 | 616.6 | 1 | 1 | 0.6 / 30.9 | 100 |
| 2000 | (i) no peer, window w/ env | 1 | 1816 | 59.4 | 16.7 | 16.7 | 16.8 | 333.4 | 1 | 1 | 0.3 / 30.6 | 66.6 |
| 2000 | (i) no peer, window w/ env | 2 | 1818 | 59.3 | 16.7 | 16.7 | 16.8 | 400 | 1 | 1 | 0.4 / 30.7 | 100 |
| 2000 | (i) no peer, window w/ env | 3 | 1816 | 59.3 | 16.7 | 16.7 | 16.8 | 349.9 | 1 | 1 | 0.3 / 30.6 | 100 |
| 2000 | (ii) peer, current | 1 | 3603 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.0 | 16.8 |
| 2000 | (ii) peer, current | 2 | 3604 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.1 | 16.8 |
| 2000 | (ii) peer, current | 3 | 3603 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.0 | 16.8 |
| 2000 | (iii) peer, import | 1 | 1505 | 24.6 | 16.7 | 16.8 | 1166.6 | 1366.6 | 51 | 33 | 36.9 / 61.1 | 16.8 |
| 2000 | (iii) peer, import | 2 | 1541 | 25.4 | 16.7 | 16.8 | 1183.3 | 1500 | 49 | 29 | 35.8 / 60.6 | 16.8 |
| 2000 | (iii) peer, import | 3 | 1543 | 25.5 | 16.7 | 16.8 | 1200 | 1633.2 | 47 | 29 | 35.6 / 60.6 | 16.8 |

## Imports in hidden A during the peer (condition iii), per window

| size | run | edits | imports | imports/min | duration p50/p95/max ms | latency edit->import end p50/p95/max ms | gap p50 ms | busy % | settled after stop ms |
|---|---|---|---|---|---|---|---|---|---|
| 500 | 1 | 301 | 104 | 103.3 | 271/321/406 | 379/479/594 | 300 | 48 | 443 |
| 500 | 2 | 300 | 81 | 80.7 | 325/575/691 | 476/777/836 | 366 | 49 | 426 |
| 500 | 3 | 301 | 98 | 97.3 | 291/357/387 | 425/532/722 | 300 | 48 | 547 |
| 2000 | 1 | 306 | 27 | 26.4 | 1179/1329/1379 | 1319/1471/2268 | 1179 | 53 | 2231 |
| 2000 | 2 | 303 | 26 | 25.7 | 1217/1395/1508 | 1350/1535/2246 | 1225 | 52 | 2130 |
| 2000 | 3 | 303 | 25 | 24.7 | 1241/1467/1649 | 1396/1676/2194 | 1241 | 53 | 2174 |

## Item 3: messages the core posted to hidden A vs what A took and processed (peer phase)

| size | env | run | long | peer edits | core: sent / owed | page: message events | page: received (receipts) | imports | model == document after stop | rendered label | doc token | on show: imports, label after ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 500 | current | 1 |  | 301 | 0 / 301 | 0 | 0 {} | 0 | False | PEER-0 | 301 | 1, 632 (import ms [392]) |
| 500 | current | 2 |  | 300 | 0 / 300 | 0 | 0 {} | 0 | False | PEER-0 | 300 | 1, 738 (import ms [406]) |
| 500 | current | 3 |  | 300 | 0 / 300 | 0 | 0 {} | 0 | False | PEER-0 | 300 | 1, 650 (import ms [436]) |
| 500 | import | 1 |  | 301 | 301 / 0 | 301 | 301 {'update': 301} | 104 | True | PEER-301 | 301 | 0, 231 (import ms []) |
| 500 | import | 2 |  | 300 | 300 / 0 | 300 | 300 {'update': 300} | 81 | True | PEER-300 | 300 | 0, 211 (import ms []) |
| 500 | import | 3 |  | 301 | 301 / 0 | 301 | 301 {'update': 301} | 98 | True | PEER-301 | 301 | 0, 254 (import ms []) |
| 500 | import | 1 | y | 2099 | 2099 / 0 | 2099 | 2099 {'update': 2099} | 647 | True | PEER-2099 | 2099 | 0, 458 (import ms []) |
| 2000 | current | 1 |  | 300 | 0 / 300 | 0 | 0 {} | 0 | False | PEER-0 | 300 | 1, 1994 (import ms [1343]) |
| 2000 | current | 2 |  | 301 | 0 / 301 | 0 | 0 {} | 0 | False | PEER-0 | 301 | 1, 2460 (import ms [1719]) |
| 2000 | current | 3 |  | 300 | 0 / 300 | 0 | 0 {} | 0 | False | PEER-0 | 300 | 1, 2115 (import ms [1389]) |
| 2000 | import | 1 |  | 306 | 306 / 0 | 306 | 306 {'update': 306} | 27 | True | PEER-306 | 306 | 0, 560 (import ms []) |
| 2000 | import | 2 |  | 303 | 303 / 0 | 303 | 303 {'update': 303} | 26 | True | PEER-303 | 303 | 0, 635 (import ms []) |
| 2000 | import | 3 |  | 303 | 303 / 0 | 303 | 303 {'update': 303} | 25 | True | PEER-303 | 303 | 0, 568 (import ms []) |
| 2000 | import | 1 | y | 2102 | 2102 / 0 | 2102 | 2102 {'update': 2102} | 140 | True | PEER-2102 | 2102 | 0, 1103 (import ms []) |

## CPU of the shared webview renderer and the extension host over the peer phase

Electron `percentCPUUsage` since the call right before the peer started (Electron divides by the 12 logical cores).

| size | env | run | webview renderer % | x12 = % of one core | extension host % | workbench renderer % |
|---|---|---|---|---|---|---|
| 500 | current | 1 | 0.33 | 4 | 0.20 | 0.57 |
| 500 | current | 2 | 0.32 | 4 | 0.22 | 0.50 |
| 500 | current | 3 | 0.40 | 5 | 0.25 | 0.57 |
| 500 | import | 1 | 5.48 | 66 | 0.32 | 0.79 |
| 500 | import | 2 | 5.76 | 69 | 0.45 | 1.04 |
| 500 | import | 3 | 5.70 | 68 | 0.42 | 0.93 |
| 2000 | current | 1 | 0.23 | 3 | 0.38 | 0.46 |
| 2000 | current | 2 | 0.35 | 4 | 0.44 | 0.56 |
| 2000 | current | 3 | 0.36 | 4 | 0.44 | 0.64 |
| 2000 | import | 1 | 6.63 | 80 | 0.80 | 1.34 |
| 2000 | import | 2 | 6.47 | 78 | 0.74 | 1.45 |
| 2000 | import | 3 | 6.49 | 78 | 0.70 | 1.35 |

## Memory of the shared webview renderer (A and B in it)

| size | env | run | RSS at start MB | RSS end of peer MB | peak MB | JS heap end before GC MB | JS heap after GC MB | Blink (embedder) after GC MB | DOM nodes |
|---|---|---|---|---|---|---|---|---|---|
| 500 | current | 1 | 339 | 264 | 340 | 31 | 30 | 58 | 31323 |
| 500 | current | 2 | 340 | 265 | 341 | 30 | 30 | 58 | 31323 |
| 500 | current | 3 | 352 | 261 | 352 | 31 | 30 | 58 | 31323 |
| 500 | import | 1 | 377 | 319 | 699 | 66 | 41 | 59 | 34072 |
| 500 | import | 2 | 352 | 315 | 721 | 54 | 39 | 60 | 34072 |
| 500 | import | 3 | 341 | 316 | 702 | 44 | 40 | 59 | 34072 |
| 2000 | current | 1 | 608 | 407 | 614 | 45 | 43 | 135 | 76533 |
| 2000 | current | 2 | 521 | 382 | 528 | 44 | 43 | 135 | 76533 |
| 2000 | current | 3 | 606 | 406 | 614 | 44 | 43 | 135 | 76533 |
| 2000 | import | 1 | 613 | 474 | 1239 | 131 | 58 | 124 | 87382 |
| 2000 | import | 2 | 606 | 455 | 1207 | 114 | 57 | 127 | 76536 |
| 2000 | import | 3 | 609 | 518 | 1251 | 140 | 57 | 124 | 87382 |

## What A's page costs: the webview renderer with A open vs after A closed (A shown, after GC)

| size | env | run | RSS with A MB | RSS 3 s / 8 s after close MB | JS heap with/without A MB | Blink heap with/without A MB | DOM nodes with/without A |
|---|---|---|---|---|---|---|---|
| 500 | current | 1 | 286 | 232 / 227 | 32 / 18 | 58 / 32 | 28397 / 15656 |
| 500 | current | 2 | 282 | 225 / 220 | 32 / 18 | 58 / 32 | 28397 / 15656 |
| 500 | current | 3 | 282 | 227 / 223 | 32 / 18 | 58 / 32 | 28397 / 15656 |
| 500 | import | 1 | 322 | 232 / 227 | 40 / 18 | 60 / 31 | 31313 / 15656 |
| 500 | import | 2 | 320 | 236 / 232 | 37 / 18 | 61 / 32 | 31313 / 15656 |
| 500 | import | 3 | 318 | 231 / 226 | 40 / 18 | 60 / 31 | 31313 / 15656 |
| 500 | import | 1 long | 399 | 243 / 239 | 66 / 18 | 61 / 31 | 31313 / 15656 |
| 2000 | current | 1 | 501 | 237 / 232 | 56 / 18 | 155 / 34 | 87381 / 15656 |
| 2000 | current | 2 | 491 | 243 / 237 | 50 / 18 | 135 / 34 | 87381 / 15656 |
| 2000 | current | 3 | 497 | 233 / 228 | 52 / 18 | 155 / 34 | 87381 / 15656 |
| 2000 | import | 1 | 476 | 238 / 234 | 58 / 18 | 143 / 32 | 76523 / 15656 |
| 2000 | import | 2 | 484 | 243 / 237 | 57 / 18 | 142 / 32 | 76523 / 15656 |
| 2000 | import | 3 | 511 | 238 / 233 | 58 / 18 | 143 / 32 | 76523 / 15656 |
| 2000 | import | 1 long | 555 | 245 / 241 | 80 / 18 | 142 / 31 | 76523 / 15656 |

## Long runs (condition iii, B idle, A hidden for the whole run): per minute

### 500 nodes, peer 420 s, 2099 edits

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 102 | 273/338/394 | 400/486/524 | 300/394 | 60, 1000/1270 | 0 | 16.7/50/383.3 | 27.2 | 5.49 (66) |
| 2 | 97 | 284/358/446 | 414/566/665 | 300/446 | 60, 1000/1246 | 0 | 16.7/66.6/449.9 | 27.8 | 6.21 (74) |
| 3 | 94 | 304/385/465 | 430/586/716 | 306/466 | 60, 1019/1384 | 0 | 16.7/50/466.6 | 28.3 | 5.84 (70) |
| 4 | 92 | 298/429/477 | 432/579/649 | 301/478 | 60, 1000/1297 | 0 | 16.7/50/483.3 | 28.2 | 6.35 (76) |
| 5 | 102 | 270/333/416 | 395/513/576 | 300/416 | 60, 1001/1259 | 0 | 16.7/33.4/399.9 | 26.8 | 5.26 (63) |
| 6 | 80 | 344/506/543 | 501/681/778 | 383/543 | 60, 987/1493 | 0 | 16.7/66.7/533.4 | 30.2 | 7.34 (88) |
| 7 | 79 | 362/453/488 | 524/710/772 | 395/488 | 60, 959/1463 | 0 | 16.7/66.7/466.7 | 30.7 | 6.49 (78) |

### 2000 nodes, peer 421 s, 2102 edits

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 20 | 1530/1821/1917 | 1637/1866/2140 | 1532/1918 | 45, 959/2656 | 0 | 16.7/16.8/1899.9 | 37.2 | 6.46 (77) |
| 2 | 21 | 1362/1676/1939 | 1469/1766/2164 | 1349/1939 | 51, 1000/2723 | 0 | 16.7/16.8/1933.2 | 35.5 | 6.60 (79) |
| 3 | 21 | 1467/1589/1604 | 1589/1684/1712 | 1467/1605 | 52, 1000/2410 | 0 | 16.7/16.8/1583.2 | 36.3 | 6.50 (78) |
| 4 | 20 | 1434/1609/1612 | 1512/1703/1758 | 1434/1612 | 52, 1000/2504 | 0 | 16.7/16.8/1600 | 34.6 | 6.30 (76) |
| 5 | 19 | 1605/2079/2079 | 1722/2189/2189 | 1582/2079 | 46, 906/2900 | 0 | 16.7/16.8/2066.5 | 36.4 | 7.26 (87) |
| 6 | 19 | 1601/1798/1798 | 1710/1968/1968 | 1496/1798 | 47, 1000/2492 | 0 | 16.7/16.8/1783.1 | 36.1 | 6.57 (79) |
| 7 | 19 | 1670/1844/1844 | 1799/2025/2025 | 1663/1844 | 46, 1000/2619 | 0 | 16.7/16.8/1833.4 | 37.4 | 7.26 (87) |

