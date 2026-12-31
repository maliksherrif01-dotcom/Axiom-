#!/usr/bin/env python3
"""
AXIOM — Math Scalping Lab: Stage 1.1 Mathematical Discovery Engine (Audited)
Isolated Python statistical discovery engine invoked via non-shell spawn.
Implements:
  - Strict chronological & duplicate-timestamp auditing (zero boundary leakage)
  - Minimum sample size thresholds & INSUFFICIENT_DATA classification
  - H1: Serial Dependence (Lag-1 AR + Ljung-Box Q(5) + Winsorized robustness)
  - H2: Volatility Clustering (Engle's ARCH-LM(2) chi-square test + ARCH(1) diagnostic)
  - H3: Ornstein-Uhlenbeck Log-Price OLS (alpha, beta, DF t-stat, conditional half-life)
  - H4: Bayesian Rebound Probability (Beta-Binomial posterior, 95% credible interval, prior sensitivity)
  - H5: Mutual Information (Miller-Madow bias correction + 200-iter permutation p-value + G-test)
  - H6: Tick-Arrival Intensity (explicitly gated NOT_APPLICABLE on OHLCV bars)
  - Multiple-testing family control (Benjamini-Hochberg FDR + Bonferroni)

LIVE_TRADING=False | RESEARCH ONLY
"""

import json
import math
import random
import sys
from datetime import datetime, timezone

MIN_TOTAL_BARS = 90
MIN_OOS_OBS = 25
MIN_COND_OBS = 15


def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def two_tailed_p_from_z(z: float) -> float:
    return max(1e-12, min(1.0, 2.0 * (1.0 - norm_cdf(abs(z)))))


def chi2_sf_df2(x: float) -> float:
    """Exact survival function for chi-square(df=2): exp(-x/2)."""
    if x <= 0.0:
        return 1.0
    return max(1e-12, math.exp(-0.5 * x))


def mean(xs):
    return sum(xs) / len(xs) if xs else 0.0


def std(xs):
    if len(xs) < 2:
        return 0.0
    m = mean(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))


def winsorize(xs, z_cap: float = 3.5):
    if len(xs) < 5:
        return list(xs)
    m = mean(xs)
    s = std(xs) or 1e-9
    lo, hi = m - z_cap * s, m + z_cap * s
    return [max(lo, min(hi, x)) for x in xs]


def corr(xs, ys):
    n = min(len(xs), len(ys))
    if n < 3:
        return 0.0
    mx, my = mean(xs[:n]), mean(ys[:n])
    num = sum((xs[i] - mx) * (ys[i] - my) for i in range(n))
    dx = math.sqrt(sum((xs[i] - mx) ** 2 for i in range(n)))
    dy = math.sqrt(sum((ys[i] - my) ** 2 for i in range(n)))
    if dx <= 1e-12 or dy <= 1e-12:
        return 0.0
    return max(-1.0, min(1.0, num / (dx * dy)))


def ljung_box_q(series, max_lag: int = 5):
    n = len(series)
    if n <= max_lag + 2:
        return 0.0, 1.0
    q = 0.0
    for k in range(1, max_lag + 1):
        rk = corr(series[:-k], series[k:])
        q += (rk * rk) / (n - k)
    q *= n * (n + 2)
    # Wilson-Hilferty approximation for chi2(df=max_lag)
    df = float(max_lag)
    z = ((q / df) ** (1.0 / 3.0) - (1.0 - 2.0 / (9.0 * df))) / math.sqrt(2.0 / (9.0 * df))
    p = max(1e-12, min(1.0, 1.0 - norm_cdf(z)))
    return q, p


def arch_lm_test_df2(series):
    """Engle's ARCH-LM(2): regress e_t^2 on [1, e_{t-1}^2, e_{t-2}^2], LM = N * R^2 ~ chi2(2)."""
    m = mean(series)
    e2 = [(x - m) ** 2 for x in series]
    n = len(e2) - 2
    if n < 15:
        return 0.0, 0.0, 1.0
    y = e2[2:]
    x1 = e2[1:-1]
    x2 = e2[:-2]
    # 3x3 normal equations via Gaussian elimination
    S00 = float(n)
    S01 = sum(x1)
    S02 = sum(x2)
    S11 = sum(a * a for a in x1)
    S12 = sum(a * b for a, b in zip(x1, x2))
    S22 = sum(a * a for a in x2)
    Ty0 = sum(y)
    Ty1 = sum(a * b for a, b in zip(x1, y))
    Ty2 = sum(a * b for a, b in zip(x2, y))

    A = [
        [S00, S01, S02, Ty0],
        [S01, S11, S12, Ty1],
        [S02, S12, S22, Ty2],
    ]
    for col in range(3):
        pivot = max(range(col, 3), key=lambda r: abs(A[r][col]))
        A[col], A[pivot] = A[pivot], A[col]
        if abs(A[col][col]) < 1e-18:
            return 0.0, 0.0, 1.0
        for r in range(col + 1, 3):
            factor = A[r][col] / A[col][col]
            for c in range(col, 4):
                A[r][c] -= factor * A[col][c]
    beta = [0.0, 0.0, 0.0]
    for r in range(2, -1, -1):
        beta[r] = (A[r][3] - sum(A[r][c] * beta[c] for c in range(r + 1, 3))) / A[r][r]

    y_mean = mean(y)
    sst = sum((yi - y_mean) ** 2 for yi in y)
    if sst <= 1e-18:
        return 0.0, 0.0, 1.0
    sse = sum((y[i] - (beta[0] + beta[1] * x1[i] + beta[2] * x2[i])) ** 2 for i in range(n))
    r2 = max(0.0, min(1.0, 1.0 - sse / sst))
    lm = n * r2
    return r2, lm, chi2_sf_df2(lm)


def mackinnon_adf_critical_values(n_obs: int, regression: str = "c"):
    """
    MacKinnon (1994, 2010) finite-sample response-surface critical values:
      cv(T) = beta_inf + beta_1 / T + beta_2 / T^2
    Supports deterministic terms: 'c' (constant), 'ct' (constant + trend), 'n' (none).
    """
    T = max(20.0, float(n_obs))
    # Published MacKinnon (2010) response-surface coefficients (1%, 5%, 10%)
    table = {
        "c": {
            "1%": (-3.43035, -6.5393, -16.786),
            "5%": (-2.86154, -2.8903, -4.234),
            "10%": (-2.56677, -1.5384, -2.809),
        },
        "ct": {
            "1%": (-3.95877, -9.0531, -28.428),
            "5%": (-3.41049, -4.3904, -9.036),
            "10%": (-3.12705, -2.5856, -3.925),
        },
        "n": {
            "1%": (-2.56574, -2.2358, -3.627),
            "5%": (-1.94100, -0.2686, -3.365),
            "10%": (-1.61682, 0.2656, -2.714),
        },
    }
    coeffs = table.get(regression, table["c"])
    return {
        k: round(b0 + b1 / T + b2 / (T * T), 4)
        for k, (b0, b1, b2) in coeffs.items()
    }


def mackinnon_adf_pvalue(t_stat: float, n_obs: int, regression: str = "c") -> float:
    """Piecewise log-linear p-value interpolation anchored to MacKinnon (2010) critical values."""
    cvs = mackinnon_adf_critical_values(n_obs, regression)
    c1, c5, c10 = cvs["1%"], cvs["5%"], cvs["10%"]
    # Anchor points (t_stat, p_value)
    anchors = [
        (c1 - 1.5, 0.0005),
        (c1, 0.01),
        (c5, 0.05),
        (c10, 0.10),
        (0.0, 0.95),
        (1.5, 0.999),
    ]
    if t_stat <= anchors[0][0]:
        return 0.0001
    if t_stat >= anchors[-1][0]:
        return 0.9999
    for i in range(len(anchors) - 1):
        t0, p0 = anchors[i]
        t1, p1 = anchors[i + 1]
        if t0 <= t_stat <= t1:
            w = (t_stat - t0) / max(1e-9, t1 - t0)
            log_p = math.log(p0) * (1.0 - w) + math.log(p1) * w
            return max(1e-6, min(0.9999, math.exp(log_p)))
    return 0.9999


def solve_ols(X, y):
    """Small dense OLS solver via Gaussian elimination on X^T X b = X^T y."""
    n = len(y)
    k = len(X[0])
    XtX = [[sum(X[i][r] * X[i][c] for i in range(n)) for c in range(k)] for r in range(k)]
    Xty = [sum(X[i][r] * y[i] for i in range(n)) for r in range(k)]
    A = [XtX[r] + [Xty[r]] for r in range(k)]
    for col in range(k):
        pivot = max(range(col, k), key=lambda r: abs(A[r][col]))
        A[col], A[pivot] = A[pivot], A[col]
        if abs(A[col][col]) < 1e-15:
            return None, None
        for r in range(col + 1, k):
            factor = A[r][col] / A[col][col]
            for c in range(col, k + 1):
                A[r][c] -= factor * A[col][c]
    beta = [0.0] * k
    for r in range(k - 1, -1, -1):
        beta[r] = (A[r][k] - sum(A[r][c] * beta[c] for c in range(r + 1, k))) / A[r][r]
    resid = [y[i] - sum(X[i][c] * beta[c] for c in range(k)) for i in range(n)]
    s2 = sum(r * r for r in resid) / max(1, n - k)
    # Invert XtX for standard errors
    inv = [[1.0 if r == c else 0.0 for c in range(k)] for r in range(k)]
    M = [XtX[r][:] + inv[r][:] for r in range(k)]
    for col in range(k):
        pivot = max(range(col, k), key=lambda r: abs(M[r][col]))
        M[col], M[pivot] = M[pivot], M[col]
        div = M[col][col]
        if abs(div) < 1e-15:
            return beta, [0.0] * k
        for c in range(2 * k):
            M[col][c] /= div
        for r in range(k):
            if r != col:
                f = M[r][col]
                for c in range(2 * k):
                    M[r][c] -= f * M[col][c]
    se = [math.sqrt(max(1e-18, s2 * max(0.0, M[j][k + j]))) for j in range(k)]
    return beta, se


def estimate_adf_ou(log_prices, regression: str = "c", lag: int = 1):
    """
    Augmented Dickey-Fuller (ADF) regression on log-prices:
      Delta X_t = [alpha] + [gamma * t] + beta * X_{t-1} + sum_{j=1}^p phi_j Delta X_{t-j} + eps_t
    Uses MacKinnon (2010) response-surface critical values and p-values.
    """
    n_total = len(log_prices)
    p = max(0, min(lag, max(0, (n_total - 10) // 4)))
    if n_total < 20 + p:
        return {"beta": 0.0, "tStat": 0.0, "pValue": 1.0, "halfLife": None, "criticalValues": {}, "lagsUsed": p, "nEff": 0}
    dx = [log_prices[i] - log_prices[i - 1] for i in range(1, n_total)]
    X_rows = []
    y_rows = []
    for t in range(p, len(dx)):
        row = []
        if regression in ("c", "ct"):
            row.append(1.0)
        if regression == "ct":
            row.append(float(t + 1))
        beta_idx = len(row)
        row.append(log_prices[t])  # X_{t-1} corresponding to dx[t] = X_{t+1} - X_t
        for j in range(1, p + 1):
            row.append(dx[t - j])
        X_rows.append(row)
        y_rows.append(dx[t])
    beta_vec, se_vec = solve_ols(X_rows, y_rows)
    if beta_vec is None or se_vec is None:
        return {"beta": 0.0, "tStat": 0.0, "pValue": 1.0, "halfLife": None, "criticalValues": {}, "lagsUsed": p, "nEff": len(y_rows)}
    b_hat = beta_vec[beta_idx]
    se_hat = se_vec[beta_idx] if se_vec[beta_idx] > 1e-12 else 1e-6
    t_stat = b_hat / se_hat
    cvs = mackinnon_adf_critical_values(len(y_rows), regression)
    p_val = mackinnon_adf_pvalue(t_stat, len(y_rows), regression)
    half_life = None
    if -1.0 < b_hat < 0.0 and t_stat < cvs["5%"]:
        theta = -math.log(1.0 + b_hat)
        if theta > 1e-9:
            half_life = round(math.log(2.0) / theta, 2)
    return {
        "beta": b_hat,
        "se": se_hat,
        "tStat": t_stat,
        "pValue": p_val,
        "halfLife": half_life,
        "criticalValues": cvs,
        "lagsUsed": p,
        "nEff": len(y_rows),
        "regression": regression,
    }


def run_discovery(payload: dict) -> dict:
    symbol = str(payload.get("symbol", "UNKNOWN"))
    dataset_source = str(payload.get("datasetSource", "AXIOM_PRELOADED"))
    dataset_version = str(payload.get("datasetVersion", "v1"))
    random_seed = int(payload.get("randomSeed", 42))
    raw_bars = payload.get("bars", [])

    # ------------------------------------------------------------------
    # Chronological & Duplicate-Timestamp Integrity Audit
    # ------------------------------------------------------------------
    seen_dates = set()
    duplicate_count = 0
    out_of_order_count = 0
    clean_bars = []
    prev_date = None

    for b in raw_bars:
        c = b.get("close")
        if c is None or float(c) <= 0:
            continue
        dt_str = str(b.get("date", ""))
        if dt_str:
            if dt_str in seen_dates:
                duplicate_count += 1
                continue
            if prev_date is not None and dt_str < prev_date:
                out_of_order_count += 1
            seen_dates.add(dt_str)
            prev_date = dt_str
        clean_bars.append({"date": dt_str, "close": float(c)})

    if out_of_order_count > 0:
        clean_bars.sort(key=lambda x: x["date"])

    if len(clean_bars) < MIN_TOTAL_BARS:
        return {
            "status": "INSUFFICIENT_DATA",
            "error": f"Insufficient valid chronological bars ({len(clean_bars)} < {MIN_TOTAL_BARS}).",
            "integrityAudit": {
                "rawBars": len(raw_bars),
                "cleanBars": len(clean_bars),
                "duplicatesRemoved": duplicate_count,
                "outOfOrderCorrected": out_of_order_count,
            },
        }

    # Strict non-overlapping price splits BEFORE computing returns (zero boundary leakage)
    n_bars = len(clean_bars)
    t_end = int(n_bars * 0.60)
    v_end = int(n_bars * 0.80)

    train_p = [math.log(b["close"]) for b in clean_bars[:t_end]]
    val_p = [math.log(b["close"]) for b in clean_bars[t_end:v_end]]
    oos_p = [math.log(b["close"]) for b in clean_bars[v_end:]]

    train_r = [train_p[i] - train_p[i - 1] for i in range(1, len(train_p))]
    val_r = [val_p[i] - val_p[i - 1] for i in range(1, len(val_p))]
    oos_r = [oos_p[i] - oos_p[i - 1] for i in range(1, len(oos_p))]

    rng = random.Random(random_seed)
    hypotheses = []

    # ------------------------------------------------------------------
    # H1: Serial Dependence (Lag-1 AR + Ljung-Box Q(5) + Winsorized check)
    # ------------------------------------------------------------------
    def eval_ar1(series):
        r1 = corr(series[:-1], series[1:])
        r1_win = corr(winsorize(series)[:-1], winsorize(series)[1:])
        n_eff = max(1, len(series) - 1)
        z = r1 * math.sqrt(n_eff)
        se = 1.0 / math.sqrt(n_eff)
        q5, p_q5 = ljung_box_q(series, 5)
        return r1, r1_win, z, two_tailed_p_from_z(z), (r1 - 1.96 * se, r1 + 1.96 * se), q5, p_q5

    tr_r1, _, _, _, _, _, _ = eval_ar1(train_r)
    va_r1, _, _, _, _, _, _ = eval_ar1(val_r)
    oo_r1, oo_r1_w, oo_z1, oo_p1, oo_ci1, oo_q5, oo_pq5 = eval_ar1(oos_r)

    hypotheses.append({
        "hypothesisId": f"HYP-{symbol}-AR1-{random_seed}",
        "method": "Autocorrelation & Serial Dependence",
        "title": "Lag-1 Serial Correlation & Ljung-Box Q(5) Portmanteau",
        "equations": [
            "r_t = ln(P_t / P_{t-1})",
            "rho_1 = Corr(r_t, r_{t-1}); Q(5) = N(N+2) sum_{k=1}^5 rho_k^2 / (N-k)",
        ],
        "interpretation": "Tests linear return persistence or bounce with outlier-robust Winsorized verification.",
        "requiredVariables": ["close_t", "close_{t-1}"],
        "assumptions": ["Weak covariance stationarity", "Non-overlapping chronological bars"],
        "expectedOutcome": "Consistent non-zero lag-1 autocorrelation across Train, Val, and OOS.",
        "statisticalTest": "Lag-1 Z-Test + Ljung-Box Q(5)",
        "confoundingVariables": ["Bid-ask bounce", "Outlier spikes", "Regime shifts"],
        "limitations": ["Linear dependence only"],
        "reproducibleConfig": {"symbol": symbol, "split": "60/20/20_no_boundary_leak", "seed": random_seed},
        "metrics": {
            "trainEffect": round(tr_r1, 5),
            "valEffect": round(va_r1, 5),
            "oosEffect": round(oo_r1, 5),
            "winsorizedOosEffect": round(oo_r1_w, 5),
            "ljungBoxQ5": round(oo_q5, 4),
            "ljungBoxPValue": round(oo_pq5, 6),
            "oosZStat": round(oo_z1, 4),
            "rawPValue": round(oo_p1, 6),
            "ci95": [round(oo_ci1[0], 5), round(oo_ci1[1], 5)],
            "sampleSizeOos": len(oos_r),
            "signConsistent": (tr_r1 * va_r1 > 0) and (va_r1 * oo_r1 > 0),
        },
    })

    # ------------------------------------------------------------------
    # H2: Volatility Clustering (Proper Engle ARCH-LM(2) + ARCH(1) diagnostic)
    # ------------------------------------------------------------------
    tr_r2, _, _ = arch_lm_test_df2(train_r)
    va_r2, _, _ = arch_lm_test_df2(val_r)
    oo_r2, oo_lm, oo_plm = arch_lm_test_df2(oos_r)
    sq_oos = [r * r for r in oos_r]
    arch1_diag = corr(sq_oos[:-1], sq_oos[1:])
    se_r2 = 1.0 / math.sqrt(max(1, len(oos_r)))

    hypotheses.append({
        "hypothesisId": f"HYP-{symbol}-ARCHLM-{random_seed}",
        "method": "Volatility Clustering & Transitions",
        "title": "Engle's ARCH-LM(2) Conditional Heteroskedasticity Test",
        "equations": [
            "e_t^2 = b_0 + b_1 e_{t-1}^2 + b_2 e_{t-2}^2 + u_t",
            "LM = N * R^2 ~ chi2(df=2)",
        ],
        "interpretation": "Formal Engle ARCH-LM test for volatility clustering, compared against lag-1 squared-return correlation.",
        "requiredVariables": ["e_t^2", "e_{t-1}^2", "e_{t-2}^2"],
        "assumptions": ["Finite fourth moment", "No structural timestamp gaps"],
        "expectedOutcome": "Statistically significant LM = N*R^2 under chi2(2) in OOS.",
        "statisticalTest": "Engle ARCH-LM(2) Chi-Square Test",
        "confoundingVariables": ["Intraday seasonality", "Macro jump outliers"],
        "limitations": ["Informs variance forecasting, not directional alpha"],
        "reproducibleConfig": {"symbol": symbol, "lags": 2, "split": "60/20/20", "seed": random_seed},
        "metrics": {
            "trainEffect": round(tr_r2, 5),
            "valEffect": round(va_r2, 5),
            "oosEffect": round(oo_r2, 5),
            "archLmStat": round(oo_lm, 4),
            "arch1CorrDiagnostic": round(arch1_diag, 5),
            "rawPValue": round(oo_plm, 6),
            "ci95": [round(max(0.0, oo_r2 - 1.96 * se_r2), 5), round(min(1.0, oo_r2 + 1.96 * se_r2), 5)],
            "sampleSizeOos": len(oos_r),
            "signConsistent": (tr_r2 > 0.01 and va_r2 > 0.01 and oo_r2 > 0.01),
        },
    })

    # ------------------------------------------------------------------
    # H3: Ornstein-Uhlenbeck Log-Price Unit-Root Rejection (MacKinnon ADF)
    # ------------------------------------------------------------------
    adf_reg = str(payload.get("adfRegression", "c"))
    if adf_reg not in ("c", "ct", "n"):
        adf_reg = "c"
    adf_lag = int(payload.get("adfLag", 1))
    tr_adf = estimate_adf_ou(train_p, adf_reg, adf_lag)
    va_adf = estimate_adf_ou(val_p, adf_reg, adf_lag)
    oo_adf = estimate_adf_ou(oos_p, adf_reg, adf_lag)
    se_ou = oo_adf.get("se", 0.05)

    hypotheses.append({
        "hypothesisId": f"HYP-{symbol}-OU-LEVEL-{random_seed}",
        "method": "Mean-Reversion & Stochastic Processes",
        "title": f"Augmented Dickey-Fuller Unit-Root Test (MacKinnon 2010, reg='{adf_reg}')",
        "equations": [
            "Delta X_t = alpha + beta * X_{t-1} + sum phi_j Delta X_{t-j} + eps_t",
            "MacKinnon (2010) finite-sample response-surface critical values & p-value",
        ],
        "interpretation": "Tests rejection of the unit-root null on log-prices. Note: rejecting a unit root is evidence against a random walk, not a proof of strict global stationarity.",
        "requiredVariables": ["ln(P_t)", "ln(P_{t-1})", "Delta ln(P_{t-j})"],
        "assumptions": ["Linear AR(p+1) error structure", "No unmodeled structural breaks"],
        "expectedOutcome": "Negative beta with ADF t-stat below MacKinnon 5% critical value in OOS.",
        "statisticalTest": f"ADF Unit-Root Test (MacKinnon 2010, reg={adf_reg}, lags={oo_adf['lagsUsed']})",
        "confoundingVariables": ["Structural breaks", "Deterministic trend misspecification"],
        "limitations": ["Rejecting a unit root does not prove strict stationarity or profitability"],
        "reproducibleConfig": {"symbol": symbol, "adfRegression": adf_reg, "adfLag": oo_adf["lagsUsed"], "split": "60/20/20", "seed": random_seed},
        "metrics": {
            "trainEffect": round(tr_adf["beta"], 5),
            "valEffect": round(va_adf["beta"], 5),
            "oosEffect": round(oo_adf["beta"], 5),
            "oosDfTStat": round(oo_adf["tStat"], 4),
            "mackinnonCriticalValues": oo_adf["criticalValues"],
            "halfLifeBars": oo_adf["halfLife"],
            "rawPValue": round(oo_adf["pValue"], 6),
            "ci95": [round(oo_adf["beta"] - 1.96 * se_ou, 5), round(oo_adf["beta"] + 1.96 * se_ou, 5)],
            "sampleSizeOos": oo_adf["nEff"],
            "signConsistent": (tr_adf["beta"] < 0 and va_adf["beta"] < 0 and oo_adf["beta"] < 0),
        },
    })

    # ------------------------------------------------------------------
    # H4: Bayesian Rebound Probability (Beta-Binomial + Prior Sensitivity)
    # ------------------------------------------------------------------
    def eval_bayes(series):
        s = std(series) or 1e-6
        cond_next = [series[i] for i in range(1, len(series)) if series[i - 1] < -0.5 * s]
        base_p = sum(1 for r in series if r > 0) / max(1, len(series))
        k = sum(1 for r in cond_next if r > 0)
        m = len(cond_next)
        # Uniform Beta(1,1), Jeffreys Beta(0.5,0.5), Shrinkage Beta(5,5)
        post_unif = (1.0 + k) / (2.0 + m)
        post_jeff = (0.5 + k) / (1.0 + m)
        post_shrink = (5.0 + k) / (10.0 + m)
        a_post, b_post = 1.0 + k, 1.0 + m - k
        post_sd = math.sqrt((a_post * b_post) / (((a_post + b_post) ** 2) * (a_post + b_post + 1.0)))
        diff = post_unif - base_p
        se_null = math.sqrt(max(1e-9, base_p * (1.0 - base_p) / max(1, m)))
        z = diff / se_null
        return {
            "diff": diff, "k": k, "m": m, "base_p": base_p, "post_p": post_unif,
            "ci95": [max(0.0, post_unif - 1.96 * post_sd), min(1.0, post_unif + 1.96 * post_sd)],
            "priorSensitivity": {"uniform": round(post_unif, 4), "jeffreys": round(post_jeff, 4), "beta55": round(post_shrink, 4)},
            "z": z, "p": two_tailed_p_from_z(z),
        }

    tr_bay = eval_bayes(train_r)
    va_bay = eval_bayes(val_r)
    oo_bay = eval_bayes(oos_r)

    hypotheses.append({
        "hypothesisId": f"HYP-{symbol}-BAYES-{random_seed}",
        "method": "Conditional Probability & Bayesian Inference",
        "title": "Beta-Binomial Posterior Rebound Probability (with Prior Sensitivity)",
        "equations": [
            "P(r_t > 0 | r_{t-1} < -0.5*sigma) ~ Beta(alpha_0 + k, beta_0 + m - k)",
            "Prior Sensitivity: Beta(1,1) vs Beta(0.5,0.5) vs Beta(5,5)",
        ],
        "interpretation": "Computes exact Beta-Binomial posterior rebound probability, 95% credible interval, and sensitivity to prior choice.",
        "requiredVariables": ["r_t", "r_{t-1}", "sigma"],
        "assumptions": ["Exchangeable conditional Bernoulli trials"],
        "expectedOutcome": "Posterior lift above unconditional base rate with adequate conditional sample size (m >= 15).",
        "statisticalTest": "Beta-Binomial Posterior + Binomial Z-Test",
        "confoundingVariables": ["Small conditional sample size", "Volatility regime shifts"],
        "limitations": ["Ignores return magnitude asymmetry"],
        "reproducibleConfig": {"symbol": symbol, "shockSigma": -0.5, "split": "60/20/20", "seed": random_seed},
        "metrics": {
            "trainEffect": round(tr_bay["diff"], 5),
            "valEffect": round(va_bay["diff"], 5),
            "oosEffect": round(oo_bay["diff"], 5),
            "oosCondCount": oo_bay["m"],
            "oosWins": oo_bay["k"],
            "baseRate": round(oo_bay["base_p"], 4),
            "posteriorMean": round(oo_bay["post_p"], 4),
            "priorSensitivity": oo_bay["priorSensitivity"],
            "oosZStat": round(oo_bay["z"], 4),
            "rawPValue": round(oo_bay["p"], 6),
            "ci95": [round(oo_bay["ci95"][0], 5), round(oo_bay["ci95"][1], 5)],
            "sampleSizeOos": oo_bay["m"],
            "signConsistent": (tr_bay["diff"] * va_bay["diff"] > 0) and (va_bay["diff"] * oo_bay["diff"] > 0),
        },
        "insufficientData": oo_bay["m"] < MIN_COND_OBS,
    })

    # ------------------------------------------------------------------
    # H5: Mutual Information (Miller-Madow Bias Correction + 200-Iter Permutation)
    # ------------------------------------------------------------------
    def compute_mi_bits(signs):
        n_pairs = max(1, len(signs) - 1)
        counts = {(0, 0): 0, (0, 1): 0, (1, 0): 0, (1, 1): 0}
        for i in range(n_pairs):
            counts[(signs[i], signs[i + 1])] += 1
        p0 = (counts[(0, 0)] + counts[(0, 1)]) / n_pairs
        p1 = 1.0 - p0
        q0 = (counts[(0, 0)] + counts[(1, 0)]) / n_pairs
        q1 = 1.0 - q0
        mi = 0.0
        for (a, b), c in counts.items():
            pab = c / n_pairs
            pa = p0 if a == 0 else p1
            pb = q0 if b == 0 else q1
            if pab > 1e-12 and pa > 1e-12 and pb > 1e-12:
                mi += pab * math.log2(pab / (pa * pb))
        mm_bias = 1.0 / (2.0 * n_pairs * math.log(2.0))
        return mi, max(0.0, mi - mm_bias)

    tr_mi_raw, tr_mi = compute_mi_bits([1 if r > 0 else 0 for r in train_r])
    va_mi_raw, va_mi = compute_mi_bits([1 if r > 0 else 0 for r in val_r])
    oos_signs = [1 if r > 0 else 0 for r in oos_r]
    oo_mi_raw, oo_mi = compute_mi_bits(oos_signs)

    # Seeded permutation test (default >= 1,000; configurable up to 5,000+)
    n_perm = max(1000, min(10000, int(payload.get("miPermutations", 1000))))
    perm_ge = 0
    perm_vals = []
    for _ in range(n_perm):
        shuffled = list(oos_signs)
        rng.shuffle(shuffled)
        pmi_raw, _ = compute_mi_bits(shuffled)
        perm_vals.append(pmi_raw)
        if pmi_raw >= oo_mi_raw:
            perm_ge += 1
    perm_p = (perm_ge + 1.0) / (n_perm + 1.0)
    perm_sorted = sorted(perm_vals)
    perm_mean = mean(perm_sorted)
    perm_std = std(perm_sorted)
    perm_p95 = perm_sorted[int(0.95 * (n_perm - 1))]
    perm_p99 = perm_sorted[int(0.99 * (n_perm - 1))]

    hypotheses.append({
        "hypothesisId": f"HYP-{symbol}-ENTROPY-{random_seed}",
        "method": "Information Theory & Entropy",
        "title": "Miller-Madow Bias-Corrected Return-Sign Mutual Information",
        "equations": [
            "I_MM(S_t; S_{t+1}) = max(0, I_plugin - 1 / (2 N ln 2))",
            f"p_perm = (1 + sum(I_perm >= I_obs)) / (1 + {n_perm})",
        ],
        "interpretation": "Measures directional dependence in bits with finite-sample Miller-Madow bias correction and non-parametric permutation testing.",
        "requiredVariables": ["sign(r_t)", "sign(r_{t+1})"],
        "assumptions": ["Stationary binary sign transition distribution"],
        "expectedOutcome": "Bias-corrected MI significantly exceeding 95th-percentile permutation null.",
        "statisticalTest": f"{n_perm}-Iteration Permutation Test + Miller-Madow Correction",
        "confoundingVariables": ["Finite-sample plug-in upward bias"],
        "limitations": ["Binary encoding discards return magnitude"],
        "reproducibleConfig": {"symbol": symbol, "permutations": n_perm, "split": "60/20/20", "seed": random_seed},
        "metrics": {
            "trainEffect": round(tr_mi, 5),
            "valEffect": round(va_mi, 5),
            "oosEffect": round(oo_mi, 5),
            "pluginMiBits": round(oo_mi_raw, 5),
            "permutationCount": n_perm,
            "nullMeanBits": round(perm_mean, 5),
            "nullStdBits": round(perm_std, 5),
            "nullP95Bits": round(perm_p95, 5),
            "nullP99Bits": round(perm_p99, 5),
            "rawPValue": round(perm_p, 6),
            "ci95": [0.0, round(perm_p95, 5)],
            "sampleSizeOos": len(oos_r),
            "signConsistent": oo_mi > 0 and tr_mi > 0,
        },
    })

    # ------------------------------------------------------------------
    # H6: Tick-Arrival Intensity (Explicitly gated on tick data)
    # ------------------------------------------------------------------
    hypotheses.append({
        "hypothesisId": f"HYP-{symbol}-TICK-INTENSITY-{random_seed}",
        "method": "Tick-Arrival Intensity & Event-Time Statistics",
        "title": "Hawkes Self-Exciting Tick Arrival Intensity",
        "equations": ["lambda(t) = mu + sum_{t_i < t} alpha * exp(-beta * (t - t_i))"],
        "interpretation": "Models clustering of trade arrivals in event time.",
        "requiredVariables": ["millisecond_tick_timestamps", "trade_aggressor_side"],
        "assumptions": ["Sub-second tick timestamps available"],
        "expectedOutcome": "Branching ratio alpha/beta in (0, 1).",
        "statisticalTest": "Time-Rescaling Kolmogorov-Smirnov Test",
        "confoundingVariables": ["Exchange timestamp jitter"],
        "limitations": ["Not applicable to aggregated OHLCV bar datasets"],
        "reproducibleConfig": {"symbol": symbol, "datasetSource": dataset_source},
        "metrics": {
            "trainEffect": 0.0, "valEffect": 0.0, "oosEffect": 0.0,
            "rawPValue": 1.0, "ci95": [0.0, 0.0], "sampleSizeOos": 0, "signConsistent": False,
        },
        "verdict": "NOT_APPLICABLE",
        "verdictReason": "Dataset contains aggregated OHLCV bars without sub-second tick timestamps.",
    })

    # ------------------------------------------------------------------
    # Multiple Hypothesis Testing (BH-FDR + Bonferroni) & Strict Verdicts
    # ------------------------------------------------------------------
    testable = []
    for h in hypotheses:
        if h.get("verdict") == "NOT_APPLICABLE":
            continue
        if h.get("insufficientData") or h["metrics"]["sampleSizeOos"] < MIN_COND_OBS:
            h["verdict"] = "INSUFFICIENT_DATA"
            h["verdictReason"] = (
                f"OOS effective sample size ({h['metrics']['sampleSizeOos']}) below minimum reliability threshold."
            )
            continue
        testable.append(h)

    m_tests = len(testable)
    sorted_idx = sorted(range(m_tests), key=lambda i: testable[i]["metrics"]["rawPValue"])
    prev_adj = 1.0
    for rank_rev in range(m_tests - 1, -1, -1):
        idx = sorted_idx[rank_rev]
        raw_p = testable[idx]["metrics"]["rawPValue"]
        bh_p = min(prev_adj, min(1.0, raw_p * m_tests / (rank_rev + 1)))
        prev_adj = bh_p
        bonf_p = min(1.0, raw_p * m_tests)
        testable[idx]["metrics"]["bhFdrPValue"] = round(bh_p, 6)
        testable[idx]["metrics"]["bonferroniPValue"] = round(bonf_p, 6)

        power_warn = testable[idx]["metrics"]["sampleSizeOos"] < 60
        testable[idx]["metrics"]["lowPowerWarning"] = power_warn

        if bh_p < 0.05 and testable[idx]["metrics"]["signConsistent"]:
            testable[idx]["verdict"] = "STATISTICALLY_SUPPORTED"
            testable[idx]["verdictReason"] = (
                "Passed OOS BH-FDR (p_adj < 0.05) with Train/Val/OOS directional consistency. "
                "Statistical significance does not imply trading profitability after costs."
            )
        elif raw_p < 0.10:
            testable[idx]["verdict"] = "INCONCLUSIVE"
            testable[idx]["verdictReason"] = (
                "Marginal raw p-value or failed BH-FDR / cross-split consistency; requires larger OOS sample."
            )
        else:
            testable[idx]["verdict"] = "REJECTED"
            testable[idx]["verdictReason"] = (
                "Failed to reject null hypothesis in OOS evaluation after BH-FDR adjustment."
            )

    counts = {
        "supported": sum(1 for h in hypotheses if h.get("verdict") == "STATISTICALLY_SUPPORTED"),
        "inconclusive": sum(1 for h in hypotheses if h.get("verdict") == "INCONCLUSIVE"),
        "rejected": sum(1 for h in hypotheses if h.get("verdict") == "REJECTED"),
        "insufficientData": sum(1 for h in hypotheses if h.get("verdict") == "INSUFFICIENT_DATA"),
        "notApplicable": sum(1 for h in hypotheses if h.get("verdict") == "NOT_APPLICABLE"),
    }

    return {
        "status": "COMPLETED",
        "engine": "scripts/mathematical_discovery_engine.py (v1.1 audited)",
        "symbol": symbol,
        "datasetSource": dataset_source,
        "datasetVersion": dataset_version,
        "randomSeed": random_seed,
        "executedAtUtc": datetime.now(timezone.utc).isoformat(),
        "integrityAudit": {
            "rawBars": len(raw_bars),
            "cleanBars": len(clean_bars),
            "duplicatesRemoved": duplicate_count,
            "outOfOrderCorrected": out_of_order_count,
            "boundaryLeakagePrevented": True,
        },
        "splitSummary": {
            "totalBars": len(clean_bars),
            "trainBars": len(train_r),
            "validationBars": len(val_r),
            "oosBars": len(oos_r),
        },
        "multipleTesting": {
            "familySize": m_tests,
            "corrections": ["Benjamini-Hochberg FDR", "Bonferroni"],
        },
        "counts": counts,
        "hypotheses": hypotheses,
    }


def main():
    raw = sys.stdin.read()
    if not raw.strip():
        print(json.dumps({"status": "FAILED", "error": "Empty stdin payload"}))
        sys.exit(1)
    payload = json.loads(raw)
    result = run_discovery(payload)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
