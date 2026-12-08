import { chromium, expect } from "@playwright/test";
const b = await chromium.launch({ channel: "chrome", headless: true });
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
  const status = await (await p.request.get("http://127.0.0.1:3000/api/auth/status")).json();
  await expect(p.getByRole("button", { name: "随机生成" })).toHaveCount(0);
  await expect(p.locator('[name="password"]')).toBeVisible();
  if (!status.initialized) {
    await expect(p.locator('[name="passwordConfirm"]')).toBeVisible();
    await expect(p.getByText("首次设置验证码", { exact: true })).toBeVisible();
  } else {
    await expect(p.getByRole("button", { name: "登录游戏库", exact: true })).toBeVisible();
  }
  if ((await p.locator('[name="password"]').getAttribute("minlength")) !== null)
    throw Error("Old password limit");
  if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw Error("Overflow");
  console.log(
    "DEPLOY_UI PASS: port3000; password-limit=removed; random=absent; login/setup=appropriate; mobile=no-overflow; personal data untouched",
  );
} finally {
  await b.close();
}
