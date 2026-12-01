# Batch simulation report

10000 campaigns, 74751 simulated years, 897011 turns, 4427s on 4 workers (19.7 ms/turn).

## Checks
- PASS — no invariant violations (money, population, ranges)
- PASS — no campaign crashed
- PASS — adaptive rulers survive more often than irrational ones
- PASS — adaptive rulers survive more often than reckless borrowers
- PASS — adaptive rulers survive more often than extreme taxers
- PASS — reckless play can cause genuine collapse (irrational collapse > 0)
- PASS — intelligent play does not guarantee survival (adaptive survival < 100%)
- PASS — no single strategy guarantees thriving
- PASS — NPC realms can be destroyed
- PASS — NPC realms can expand
- PASS — smaller armies sometimes win battles
- PASS — both crowns can fall in the same campaign

## By ruler strategy (per crown)

| strategy | n | survived % | thriving % | collapsed % | defaulted % | provinces end/start | pop end/start | coup % | exiled % |
|---|---|---|---|---|---|---|---|---|---|
| adaptive | 2800 | 91 | 77.8 | 9 | 5.5 | 1.26 | 0.94 | 8.8 | 8.9 |
| aggressive | 1900 | 91.4 | 75.4 | 8.6 | 12.8 | 1.39 | 0.96 | 8.8 | 8.8 |
| peaceful | 1900 | 91.3 | 78.2 | 8.7 | 4.5 | 1.13 | 0.91 | 8.7 | 8.7 |
| extremeTax | 1900 | 83.3 | 15.4 | 16.7 | 10.3 | 0.92 | 0.58 | 16.5 | 16.6 |
| borrowing | 1900 | 90.4 | 68.7 | 9.6 | 27.7 | 1.26 | 0.94 | 9.5 | 9.6 |
| neglectMilitary | 1900 | 89.6 | 74.4 | 10.4 | 3.6 | 1.09 | 0.89 | 10.3 | 10.4 |
| isolation | 1900 | 89.7 | 72.1 | 10.3 | 7.5 | 1.21 | 0.91 | 9.6 | 9.9 |
| cooperation | 2900 | 91 | 79.1 | 9 | 4.6 | 1.27 | 0.94 | 9 | 9 |
| conflict | 1000 | 90.5 | 75.9 | 9.5 | 6.3 | 1.36 | 0.97 | 9.3 | 9.5 |
| irrational | 1900 | 55.5 | 7.9 | 44.5 | 55.1 | 0.48 | 0.43 | 43.5 | 43.7 |

## By difficulty

| difficulty | campaigns | adaptive survival % | adaptive thriving % | all crowns survival % |
|---|---|---|---|---|
| story | 2503 | 93.4 | 82.6 | 89.6 |
| sovereign | 2499 | 91 | 78.1 | 86.8 |
| merciless | 2499 | 89 | 75.3 | 85.4 |
| iron | 2499 | 90.2 | 74.7 | 84.7 |

## By campaign length

| years | crowns | survival % |
|---|---|---|
| 2 | 2996 | 99.5 |
| 3 | 4008 | 98.4 |
| 5 | 4998 | 90.1 |
| 8 | 3596 | 80.3 |
| 12 | 2194 | 74.3 |
| 20 | 1402 | 63.3 |
| 30 | 806 | 60.4 |

## World

```json
{
  "npc": {
    "meanDestroyedPerCampaign": 0.16,
    "campaignsWithNpcDestroyed": 14.8,
    "meanGrew": 11.53,
    "meanShrank": 2.17,
    "meanRegimesSpawned": 0.29
  },
  "battles": {
    "total": 947335,
    "smallerSideWon": 124015
  },
  "events": {
    "battles": 973269,
    "wars": 64117,
    "rulersDied": 58656,
    "coups": 12561,
    "revolts": 326084,
    "famines": 228796,
    "epidemics": 133134,
    "defaults": 86717,
    "factionsDestroyed": 2548
  },
  "bothCrownsFellPct": 3.4,
  "invariantViolations": 0
}
```