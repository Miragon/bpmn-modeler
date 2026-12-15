windows: 4, failed: 0

## Setup

| size | env | run | open A ms | open B ms | A, B pid | workbench pid | A hidden: iframe style |
|---|---|---|---|---|---|---|---|
| 500 | import | 1 long | 1487 | 1073 | 2682, 2682 | 2506 | display=inline visibility=hidden w=922 |
| 2000 | import | 1 long | 3111 | 1201 | 3017, 3017 | 2841 | display=inline visibility=hidden w=922 |
| 500 | import | 1 long | 1361 | 1057 | 3351, 3351 | 3175 | display=inline visibility=hidden w=922 |
| 2000 | import | 1 long | 2706 | 1212 | 3681, 3681 | 3505 | display=inline visibility=hidden w=922 |

## B frame times (rAF deltas in B's page while B's canvas scrolls), per window

| size | condition | run | frames | fps | p50 ms | p95 ms | p99 ms | max ms | >50 ms | >250 ms | stuck s / total s | workbench max ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|

## Imports in hidden A during the peer (condition iii), per window

| size | run | edits | imports | imports/min | duration p50/p95/max ms | latency edit->import end p50/p95/max ms | gap p50 ms | busy % | settled after stop ms |
|---|---|---|---|---|---|---|---|---|---|

## Item 3: messages the core posted to hidden A vs what A took and processed (peer phase)

| size | env | run | long | peer edits | core: sent / owed | page: message events | page: received (receipts) | imports | model == document after stop | rendered label | doc token | on show: imports, label after ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 500 | import | 1 | y | 2108 | 2108 / 0 | 2108 | 2108 {'update': 2108} | 723 | True | PEER-2108 | 2108 | 0, 354 (import ms []) |
| 500 | import | 1 | y | 2102 | 2102 / 0 | 2102 | 2102 {'update': 2102} | 697 | True | PEER-2102 | 2102 | 0, 343 (import ms []) |
| 2000 | import | 1 | y | 2112 | 2112 / 0 | 2112 | 2112 {'update': 2112} | 169 | True | PEER-2112 | 2112 | 0, 719 (import ms []) |
| 2000 | import | 1 | y | 2103 | 2103 / 0 | 2103 | 2103 {'update': 2103} | 171 | True | PEER-2103 | 2103 | 0, 688 (import ms []) |

## CPU of the shared webview renderer and the extension host over the peer phase

Electron `percentCPUUsage` since the call right before the peer started (Electron divides by the 12 logical cores).

| size | env | run | webview renderer % | x12 = % of one core | extension host % | workbench renderer % |
|---|---|---|---|---|---|---|

## Memory of the shared webview renderer (A and B in it)

| size | env | run | RSS at start MB | RSS end of peer MB | peak MB | JS heap end before GC MB | JS heap after GC MB | Blink (embedder) after GC MB | DOM nodes |
|---|---|---|---|---|---|---|---|---|---|

## What A's page costs: the webview renderer with A open vs after A closed (A shown, after GC)

| size | env | run | RSS with A MB | RSS 3 s / 8 s after close MB | JS heap with/without A MB | Blink heap with/without A MB | DOM nodes with/without A |
|---|---|---|---|---|---|---|---|
| 500 | import | 1 long | 421 | 249 / 243 | 81 / 18 | 61 / 31 | 31313 / 15656 |
| 500 | import | 1 long | 406 | 247 / 243 | 67 / 18 | 61 / 31 | 31313 / 15656 |
| 2000 | import | 1 long | 583 | 252 / 248 | 84 / 18 | 142 / 31 | 76523 / 15656 |
| 2000 | import | 1 long | 557 | 249 / 246 | 85 / 18 | 145 / 34 | 76523 / 15656 |

## Long runs (condition iii, B idle, A hidden for the whole run): per minute

### 500 nodes, window HIDDEN, peer 422 s, 2108 edits, started 2026-12-15T10:57:55.689Z

window hidden: {'top': 'visible', 'a': 'visible', 'visible': False}

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 103 | 274/320/348 | 388/488/528 | 300/388 | 61, 1002/1210 | 0 | 16.7/33.3/333.4 | 27.1 | 5.30 (64) | visible/visible | 49.9 |
| 2 | 104 | 263/319/367 | 382/488/736 | 300/374 | 60, 1010/1232 | 0 | 16.7/216.6/350 | 26.7 | 5.36 (64) | visible/visible | 55.7 |
| 3 | 102 | 270/341/382 | 390/504/745 | 300/394 | 60, 1000/1269 | 0 | 16.7/216.6/383.4 | 27.2 | 5.48 (66) | visible/visible | 58.7 |
| 4 | 102 | 274/314/361 | 395/509/758 | 300/379 | 60, 1003/1282 | 0 | 16.7/50/350 | 27.1 | 5.30 (64) | visible/visible | 60.3 |
| 5 | 101 | 267/363/463 | 412/504/602 | 300/463 | 60, 1012/1277 | 0 | 16.7/99.9/466.7 | 27.4 | 5.12 (61) | visible/visible | 71.5 |
| 6 | 103 | 264/317/370 | 381/478/772 | 300/378 | 60, 1000/1262 | 0 | 16.7/216.6/383.3 | 27.0 | 5.51 (66) | visible/visible | 73.6 |
| 7 | 104 | 267/325/363 | 369/471/760 | 300/373 | 60, 1025/1321 | 0 | 16.7/216.7/350 | 27.2 | 5.80 (70) | visible/visible | 90.4 |

### 2000 nodes, window HIDDEN, peer 423 s, 2112 edits, started 2026-12-15T11:05:17.903Z

window hidden: {'top': 'visible', 'a': 'visible', 'visible': False}

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 25 | 1210/1319/1333 | 1317/1476/1535 | 1210/1333 | 55, 1000/2147 | 0 | 16.7/16.8/1316.6 | 35.2 | 6.43 (77) | visible/visible | 95.8 |
| 2 | 25 | 1211/1402/1440 | 1350/1587/2048 | 1210/1442 | 53, 1000/2192 | 0 | 16.7/16.8/1416.6 | 36.0 | 7.09 (85) | visible/visible | 72.9 |
| 3 | 25 | 1184/1415/1438 | 1323/1488/1572 | 1175/1438 | 55, 1000/2396 | 0 | 16.7/16.8/1416.6 | 35.3 | 6.88 (83) | visible/visible | 75.2 |
| 4 | 22 | 1327/1634/1669 | 1470/1771/1854 | 1334/1669 | 51, 1000/2212 | 0 | 16.7/16.8/1649.9 | 35.2 | 6.16 (74) | visible/visible | 84.2 |
| 5 | 21 | 1441/1643/1758 | 1562/1858/2023 | 1441/1758 | 45, 1046/2352 | 0 | 16.7/16.8/1749.9 | 36.3 | 6.59 (79) | visible/visible | 89.3 |
| 6 | 24 | 1229/1454/1480 | 1305/1627/1645 | 1230/1480 | 52, 1022/2224 | 0 | 16.7/16.8/1466.6 | 35.6 | 6.86 (82) | visible/visible | 92.2 |
| 7 | 25 | 1193/1350/1434 | 1337/1511/1533 | 1185/1434 | 54, 1000/2305 | 0 | 16.7/16.8/1433.3 | 35.7 | 7.35 (88) | visible/visible | 94.2 |

### 500 nodes, window shown, peer 421 s, 2102 edits, started 2026-12-15T11:12:46.767Z

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 103 | 274/317/377 | 397/497/574 | 300/377 | 60, 1023/1255 | 0 | 16.7/33.5/383.3 | 27.3 | 5.48 (66) | visible/visible | 49.3 |
| 2 | 101 | 272/327/393 | 395/503/667 | 300/393 | 60, 1001/1315 | 0 | 16.7/50/383.3 | 27.2 | 5.46 (66) | visible/visible | 52.5 |
| 3 | 100 | 278/348/385 | 400/518/681 | 300/386 | 60, 1000/1280 | 0 | 16.7/50/383.4 | 27.4 | 5.68 (68) | visible/visible | 58 |
| 4 | 96 | 291/383/549 | 410/569/759 | 300/549 | 60, 1000/1322 | 0 | 16.7/66.6/533.3 | 28.1 | 5.47 (66) | visible/visible | 68.6 |
| 5 | 96 | 289/371/396 | 423/568/821 | 300/410 | 60, 1034/1303 | 0 | 16.7/66.7/383.4 | 28.3 | 5.15 (62) | visible/visible | 70.7 |
| 6 | 99 | 276/353/444 | 402/547/782 | 300/444 | 60, 1001/1296 | 0 | 16.7/50/449.9 | 27.5 | 5.02 (60) | visible/visible | 73.8 |
| 7 | 100 | 281/337/378 | 407/524/837 | 300/383 | 60, 1003/1282 | 0 | 16.7/233.3/366.6 | 27.9 | 5.34 (64) | visible/visible | 76.3 |

### 2000 nodes, window shown, peer 421 s, 2103 edits, started 2026-12-15T11:20:06.960Z

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 26 | 1165/1378/1390 | 1269/1452/1609 | 1166/1390 | 56, 1000/2180 | 0 | 16.7/16.8/1366.6 | 35.8 | 6.75 (81) | visible/visible | 66.6 |
| 2 | 24 | 1190/1353/1368 | 1319/1488/1564 | 1190/1368 | 55, 1000/2175 | 0 | 16.7/16.8/1350 | 34.7 | 5.84 (70) | visible/visible | 103.8 |
| 3 | 25 | 1205/1304/1415 | 1384/1585/1909 | 1205/1417 | 55, 1024/2166 | 0 | 16.7/16.8/1400 | 35.5 | 6.43 (77) | visible/visible | 75.9 |
| 4 | 24 | 1222/1429/1533 | 1345/1533/1626 | 1232/1533 | 51, 1000/2355 | 0 | 16.7/16.8/1516.6 | 35.5 | 6.48 (78) | visible/visible | 84.4 |
| 5 | 23 | 1293/1382/1455 | 1394/1538/1546 | 1277/1455 | 49, 1000/2183 | 0 | 16.7/16.8/1450.1 | 35.1 | 6.02 (72) | visible/visible | 118.8 |
| 6 | 24 | 1204/1392/1539 | 1330/1689/2154 | 1207/1539 | 53, 1000/2510 | 0 | 16.7/16.8/1533.2 | 35.2 | 6.45 (77) | visible/visible | 119.9 |
| 7 | 24 | 1223/1410/1893 | 1338/1929/2061 | 1236/1893 | 50, 1047/2307 | 0 | 16.7/16.8/1883.4 | 35.7 | 6.79 (81) | visible/visible | 93.5 |

