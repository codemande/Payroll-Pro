import api from "./api";

// LOGIN
export const login = async (email, password) => {
  const res = await api.post("/auth/login", {
    email,
    password,
  });
  return res.data; // { user } when signed in, or { mfaRequired: true, mfaToken } when a 2FA code is needed next
};

// Second step of a two-factor sign-in: the step token from login() plus the 6-digit code (or a backup code)
export const verifyTwoFactor = async (mfaToken, code) => {
  const res = await api.post("/auth/2fa/verify", { mfaToken, code });
  return res.data;
};

// TWO-FACTOR SETTINGS (signed-in staff)
export const twoFactorStatus = async () => (await api.get("/auth/2fa")).data;
export const twoFactorSetup = async (currentPassword) => (await api.post("/auth/2fa/setup", { currentPassword })).data;
export const twoFactorEnable = async (code) => (await api.post("/auth/2fa/enable", { code })).data;
export const twoFactorDisable = async (currentPassword, code) => (await api.post("/auth/2fa/disable", { currentPassword, code })).data;
export const twoFactorNewBackupCodes = async (currentPassword, code) => (await api.post("/auth/2fa/backup-codes", { currentPassword, code })).data;

// READ-ONLY DEMO LOGIN (no password)
export const demoLogin = async () => {
  const res = await api.post("/auth/demo");
  return res.data;
};

// READ-ONLY DEMO EMPLOYEE LOGIN (no password): the employee portal with a demo employee's payslips
export const demoEmployeeLogin = async () => {
  const res = await api.post("/auth/demo-employee");
  return res.data;
};

// REGISTER
export const register = async (email, password, fullName) => {
  const res = await api.post("/auth/register", {
    email,
    password,
    fullName,
  });
  return res.data;
};

// GET CURRENT USER
export const getMe = async () => {
  const res = await api.get("/auth/me");
  return res.data;
};

// LOGOUT
export const logout = async () => {
  const res = await api.post("/auth/logout");
  return res.data;
};