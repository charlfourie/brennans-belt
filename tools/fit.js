// Small fitting helpers: least squares and binned lookup tables.

// Ordinary least squares via normal equations. X: rows of features (include 1 for intercept).
export function ols(X, y) {
  const k = X[0].length;
  const A = Array.from({ length: k }, () => new Array(k + 1).fill(0));
  for (let r = 0; r < X.length; r++) {
    const x = X[r];
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j];
      A[i][k] += x[i] * y[r];
    }
  }
  for (let i = 0; i < k; i++) A[i][i] += 1e-9; // tiny ridge for stability
  // Gaussian elimination with partial pivoting
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let j = c; j <= k; j++) A[r][j] -= f * A[c][j];
    }
  }
  const beta = A.map((row, i) => row[k] / row[i]);
  const pred = X.map((x) => x.reduce((a, v, i) => a + v * beta[i], 0));
  const mean = y.reduce((a, b) => a + b, 0) / y.length;
  const ssTot = y.reduce((a, v) => a + (v - mean) ** 2, 0);
  const ssRes = y.reduce((a, v, i) => a + (v - pred[i]) ** 2, 0);
  return { beta, r2: ssTot ? 1 - ssRes / ssTot : 1, rmse: Math.sqrt(ssRes / y.length), n: y.length };
}

// Average y per bin of x; empty bins are filled by linear interpolation, then
// the table is made monotone in the given direction ('down' = y never rises as x rises).
export function binTable(xs, ys, lo, hi, step, monotone) {
  const nb = Math.round((hi - lo) / step) + 1;
  const sum = new Array(nb).fill(0), cnt = new Array(nb).fill(0);
  xs.forEach((x, i) => {
    const b = Math.max(0, Math.min(nb - 1, Math.round((x - lo) / step)));
    sum[b] += ys[i]; cnt[b]++;
  });
  const vals = sum.map((s, i) => (cnt[i] ? s / cnt[i] : null));
  const known = vals.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0);
  for (let i = 0; i < nb; i++) {
    if (vals[i] !== null) continue;
    const left = known.filter((k) => k < i).pop(), right = known.find((k) => k > i);
    if (left === undefined) vals[i] = vals[right] ?? 0;
    else if (right === undefined) vals[i] = vals[left];
    else vals[i] = vals[left] + ((vals[right] - vals[left]) * (i - left)) / (right - left);
  }
  if (monotone === 'down') for (let i = 1; i < nb; i++) vals[i] = Math.min(vals[i], vals[i - 1]);
  if (monotone === 'up') for (let i = 1; i < nb; i++) vals[i] = Math.max(vals[i], vals[i - 1]);
  return { lo, step, values: vals.map((v) => Math.round(v * 1e5) / 1e5), counts: cnt };
}

export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
