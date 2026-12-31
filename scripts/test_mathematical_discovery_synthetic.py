#!/usr/bin/env python3
"""
AXIOM — Stage 1.1 Synthetic-Data Statistical Verification Suite
Unit tests ONLY (never presented as market performance).
Verifies that mathematical_discovery_engine.py accurately distinguishes
known mathematical processes from independent random noise.
"""

import math
import random
from mathematical_discovery_engine import run_discovery


def make_bars_from_returns(rets, start_price=100.0):
    bars = [{"date": "2024-01-0001", "close": start_price}]
    px = start_price
    for i, r in enumerate(rets):
        px = max(0.01, px * math.exp(r))
        bars.append({"date": f"2024-01-{i+2:04d}", "close": px})
    return bars


def test_suite():
    rng = random.Random(2026)
    n = 600
    results = {}

    # 1. Independent Gaussian White Noise (expect 0 supported hypotheses)
    iid_rets = [rng.gauss(0, 0.01) for _ in range(n)]
    res_iid = run_discovery({"symbol": "SYN_IID", "randomSeed": 1, "bars": make_bars_from_returns(iid_rets)})
    results["1_iid_noise"] = {
        "supported": res_iid["counts"]["supported"],
        "pass": res_iid["counts"]["supported"] == 0,
    }

    # 2. Autocorrelated AR(1) Returns (phi = 0.45 -> expect AR1 STATISTICALLY_SUPPORTED)
    ar_rets = [0.0]
    for _ in range(n):
        ar_rets.append(0.45 * ar_rets[-1] + rng.gauss(0, 0.01))
    res_ar = run_discovery({"symbol": "SYN_AR1", "randomSeed": 2, "bars": make_bars_from_returns(ar_rets)})
    h_ar = next(h for h in res_ar["hypotheses"] if "AR1" in h["hypothesisId"])
    results["2_ar1_autocorr"] = {
        "verdict": h_ar["verdict"],
        "oosEffect": h_ar["metrics"]["oosEffect"],
        "pass": h_ar["verdict"] == "STATISTICALLY_SUPPORTED",
    }

    # 3. GARCH(1,1) Volatility Clustering (expect ARCHLM STATISTICALLY_SUPPORTED)
    garch_rets = []
    var = 0.0001
    for _ in range(900):
        r = rng.gauss(0, math.sqrt(var))
        garch_rets.append(r)
        var = 0.00001 + 0.35 * (r * r) + 0.55 * var
    res_garch = run_discovery({"symbol": "SYN_GARCH", "randomSeed": 3, "bars": make_bars_from_returns(garch_rets)})
    h_arch = next(h for h in res_garch["hypotheses"] if "ARCHLM" in h["hypothesisId"])
    results["3_garch_vol_cluster"] = {
        "verdict": h_arch["verdict"],
        "archLmStat": h_arch["metrics"]["archLmStat"],
        "pass": h_arch["verdict"] == "STATISTICALLY_SUPPORTED",
    }

    # 4. Mean-Reverting Ornstein-Uhlenbeck Log-Price Process (expect OU-LEVEL supported + finite half-life)
    ou_bars = []
    x = math.log(100.0)
    mu = math.log(100.0)
    for i in range(801):
        x = x + 0.22 * (mu - x) + rng.gauss(0, 0.01)
        ou_bars.append({"date": f"2024-01-{i+1:04d}", "close": math.exp(x)})
    res_ou = run_discovery({"symbol": "SYN_OU", "randomSeed": 4, "bars": ou_bars})
    h_ou = next(h for h in res_ou["hypotheses"] if "OU-LEVEL" in h["hypothesisId"])
    results["4_ou_mean_revert"] = {
        "verdict": h_ou["verdict"],
        "halfLifeBars": h_ou["metrics"]["halfLifeBars"],
        "pass": h_ou["verdict"] == "STATISTICALLY_SUPPORTED" and h_ou["metrics"]["halfLifeBars"] is not None,
    }

    # 5. Random-Walk Price Process (expect OU-LEVEL REJECTED and halfLifeBars is None)
    h_rw_ou = next(h for h in res_iid["hypotheses"] if "OU-LEVEL" in h["hypothesisId"])
    results["5_random_walk_no_ou"] = {
        "verdict": h_rw_ou["verdict"],
        "halfLifeBars": h_rw_ou["metrics"]["halfLifeBars"],
        "pass": h_rw_ou["verdict"] != "STATISTICALLY_SUPPORTED" and h_rw_ou["metrics"]["halfLifeBars"] is None,
    }

    # 6. Conditional Rebound Probability (85% rebound after -0.5sigma shock -> expect BAYES supported)
    reb_rets = [rng.gauss(0, 0.01)]
    for _ in range(n):
        if reb_rets[-1] < -0.005:
            reb_rets.append(abs(rng.gauss(0.008, 0.004)) if rng.random() < 0.88 else -abs(rng.gauss(0.005, 0.003)))
        else:
            reb_rets.append(rng.gauss(0, 0.01))
    res_reb = run_discovery({"symbol": "SYN_REBOUND", "randomSeed": 6, "bars": make_bars_from_returns(reb_rets)})
    h_bay = next(h for h in res_reb["hypotheses"] if "BAYES" in h["hypothesisId"])
    results["6_cond_rebound"] = {
        "verdict": h_bay["verdict"],
        "posteriorMean": h_bay["metrics"]["posteriorMean"],
        "pass": h_bay["verdict"] == "STATISTICALLY_SUPPORTED",
    }

    # 7. Dependent Binary Return Sequence (Markov p_stay=0.82 -> expect ENTROPY supported)
    dep_rets = [0.005]
    for _ in range(n):
        same = rng.random() < 0.82
        sign = (1 if dep_rets[-1] > 0 else -1) * (1 if same else -1)
        dep_rets.append(sign * abs(rng.gauss(0.005, 0.002)))
    res_dep = run_discovery({"symbol": "SYN_MARKOV", "randomSeed": 7, "bars": make_bars_from_returns(dep_rets)})
    h_mi = next(h for h in res_dep["hypotheses"] if "ENTROPY" in h["hypothesisId"])
    results["7_dependent_binary_mi"] = {
        "verdict": h_mi["verdict"],
        "oosEffect": h_mi["metrics"]["oosEffect"],
        "pass": h_mi["verdict"] == "STATISTICALLY_SUPPORTED",
    }

    # 8. Insufficient Data Guard (40 bars -> must return INSUFFICIENT_DATA)
    res_small = run_discovery({"symbol": "SYN_SMALL", "randomSeed": 8, "bars": make_bars_from_returns(iid_rets[:40])})
    results["8_insufficient_data_guard"] = {
        "status": res_small["status"],
        "pass": res_small["status"] == "INSUFFICIENT_DATA",
    }

    # 9. MacKinnon ADF deterministic-term specifications ('c', 'ct', 'n') on OU vs Random Walk
    res_ou_ct = run_discovery({"symbol": "SYN_OU_CT", "randomSeed": 9, "adfRegression": "ct", "bars": ou_bars})
    res_rw_n = run_discovery({"symbol": "SYN_RW_N", "randomSeed": 9, "adfRegression": "n", "bars": make_bars_from_returns(iid_rets)})
    h_ou_ct = next(h for h in res_ou_ct["hypotheses"] if "OU-LEVEL" in h["hypothesisId"])
    h_rw_n = next(h for h in res_rw_n["hypotheses"] if "OU-LEVEL" in h["hypothesisId"])
    results["9_adf_deterministic_terms"] = {
        "ou_ct_verdict": h_ou_ct["verdict"],
        "rw_n_verdict": h_rw_n["verdict"],
        "pass": h_ou_ct["verdict"] == "STATISTICALLY_SUPPORTED" and h_rw_n["verdict"] != "STATISTICALLY_SUPPORTED",
    }

    # 10. Permutation-test reproducibility (1,000 permutations, identical seed -> identical p-value & nullMean)
    res_perm_a = run_discovery({"symbol": "SYN_PERM", "randomSeed": 77, "miPermutations": 1000, "bars": make_bars_from_returns(dep_rets)})
    res_perm_b = run_discovery({"symbol": "SYN_PERM", "randomSeed": 77, "miPermutations": 1000, "bars": make_bars_from_returns(dep_rets)})
    ha = next(h for h in res_perm_a["hypotheses"] if "ENTROPY" in h["hypothesisId"])
    hb = next(h for h in res_perm_b["hypotheses"] if "ENTROPY" in h["hypothesisId"])
    results["10_permutation_reproducibility"] = {
        "permCount": ha["metrics"]["permutationCount"],
        "pA": ha["metrics"]["rawPValue"],
        "pB": hb["metrics"]["rawPValue"],
        "pass": ha["metrics"]["permutationCount"] == 1000 and ha["metrics"]["rawPValue"] == hb["metrics"]["rawPValue"] and ha["metrics"]["nullMeanBits"] == hb["metrics"]["nullMeanBits"],
    }

    all_pass = all(v["pass"] for v in results.values())
    for k, v in results.items():
        print(f"{k}: {v}")
    print(f"ALL_SYNTHETIC_TESTS_PASSED={all_pass}")
    if not all_pass:
        raise SystemExit(1)


if __name__ == "__main__":
    test_suite()
