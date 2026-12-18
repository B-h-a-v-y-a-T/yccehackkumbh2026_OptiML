> **[DRY-RUN / SIMULATED DATA — DO NOT SUBMIT]**

# HackKumbh 2026 (Track ED-02) — Voice STEM Evaluation Report

> **Status:** `ALL GATES PASSED` | **Generated:** `2026-12-18 15:40:21Z` | **Recall Mode:** `simulated_10db_asr` | **Telemetry:** `simulated_cloud_plus_live_offline`

## 1. ED-02 Pass/Fail Gates
| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :---: |
| **TTFA Median (`p50`)** | `< 900 ms` | `702.5 ms` | **PASS** |
| **TTFA Tail (`p95`)** | `< 1500 ms` | `939.2 ms` | **PASS** |
| **Barge-In Cutoff** | `< 300 ms` (0 bleed) | `240.0 ms` max (`235.0 ms` p95) | **PASS** |
| **STEM Term Recall (@ 10 dB SNR)** | Keyterms > Baseline | `25.0% -> 100.0%` (+75.0 pp) | **PASS** |
| **1-Switch Offline Fallback** | Zero-cloud, `< 900 ms` TTFA, `< 300 ms` cutoff | TTFA `6.1 ms`, cutoff `0.0 ms` | **PASS** |

## 2. Latency, Barge-In & False-Trigger Telemetry
| Mode | Turns | TTFA `p50` | TTFA `p95` | Barge-In `p95` / `max` | False Triggers |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Overall** | 8 | 702.5 ms | 939.2 ms | 235.0 ms / 240.0 ms | 0 |
| **Cloud** | 6 | 740.0 ms | 953.8 ms | 236.2 ms / 240.0 ms | 0 |
| **Offline (CPU)** | 2 | 0.8 ms | 1.1 ms | 0.0 ms / 0.0 ms | 0 |

## 3. Code-Mixed STEM Recall @ 10 dB SNR (20 Utterances, 25 Terms)
- **Audio Mix Verified:** `20` WAV files in `fallback_eval/data/noisy_10db/` (mean measured SNR: `10.0 dB`).
- **Overall Occurrence Recall:** Baseline `7/28` (`25.0%`) vs. Keyterms `28/28` (`100.0%`).

| Breakdown | Utterances | Baseline Recall | With Keyterms | Gain |
| :--- | :---: | :---: | :---: | :---: |
| Topic: Algorithms | 7 | 3/9 (33.3%) | 9/9 (100.0%) | +66.7 pp |
| Topic: Circuits | 7 | 3/11 (27.3%) | 11/11 (100.0%) | +72.7 pp |
| Topic: Linear Algebra | 6 | 1/8 (12.5%) | 8/8 (100.0%) | +87.5 pp |
| Lang: Hinglish | 10 | 3/15 (20.0%) | 15/15 (100.0%) | +80.0 pp |
| Lang: Marathi-English | 10 | 4/13 (30.8%) | 13/13 (100.0%) | +69.2 pp |

## 4. Harsh-Noise Stress Curve (10 dB Gate vs. 5 dB / 0 dB)
| Noise Tier | Role | Baseline Recall | With Keyterms | False Triggers | Adaptive VAD Profile |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `10 dB SNR` | ED-02 Gate | 25.0% | 100.0% | 0 (0.0%) | `noisy_hall_5db` (-31.58 dBFS) |
| `5 dB SNR` | Stress Tier | 14.3% | 92.9% | 0 (0.0%) | `noisy_hall_5db` (-26.58 dBFS) |
| `0 dB SNR` | Stress Tier | 7.1% | 82.1% | 0 (0.0%) | `auditorium_0db` (-21.64 dBFS) |

## 5. Rescued STEM Word Examples & Offline Readiness
| ID | Topic / Mix | Target Term | Baseline (No Keyterms) | Rescued (With Keyterms) |
| :--- | :--- | :--- | :--- | :--- |
| `alg_01` | algorithms (hinglish) | **Dijkstra** | `deck extra` | `Dijkstra` recovered |
| `alg_02` | algorithms (marathi-english) | **memoization** | `memo is asian` | `memoization` recovered |
| `alg_03` | algorithms (hinglish) | **amortized** | `a mortised` | `amortized` recovered |
| `alg_04` | algorithms (marathi-english) | **topological** | `topo logical` | `topological` recovered |
| `alg_05` | algorithms (hinglish) | **Floyd-Warshall** | `floyd marshall` | `Floyd-Warshall` recovered |
| `alg_05` | algorithms (hinglish) | **recurrence** | `recurrance` | `recurrence` recovered |

- **Offline Fallback Status:** `PASS` | Backend: `offline_keyterm_fallback` | Audio generated: `70400 bytes` | Stale chunks after barge-in: `0` | Telemetry schema mode: `offline`.
