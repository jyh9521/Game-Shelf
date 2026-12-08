"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";

// Steam's cross-site GET never writes data. A same-origin POST supplies the
// existing Strict session cookie and request header after the user returns.
export default function SteamCallback() {
  const [message, setMessage] = useState("已从 Steam 返回。请在当前登录会话中完成验证。"),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false),
    [canceled, setCanceled] = useState(false);
  useEffect(() => {
    const mode = new URLSearchParams(window.location.search).get("openid.mode");
    if (mode === "cancel") {
      setCanceled(true);
      setMessage("已取消 Steam 登录，未更改当前账号连接。返回游戏库后可随时重新发起验证。");
    }
  }, []);
  return (
    <main className="auth-page">
      <section className="panel steam-callback-card">
        <span className="eyebrow">STEAM OPENID</span>
        <h1>完成 Steam 账号验证</h1>
        <p role="status">{message}</p>
        <div className="steam-callback-actions">
          {!done && !canceled && (
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await api<{ steamId: string }>("steam/account/complete", "POST", {
                    query: window.location.search.slice(1),
                  });
                  setMessage(
                    `已验证 Steam 账号 ${r.steamId}。返回游戏库后打开 Steam 预览，即可确认导入。`,
                  );
                  setDone(true);
                  window.history.replaceState(null, "", "/steam/callback");
                } catch (e) {
                  setMessage((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              完成验证
            </button>
          )}
          <Link href="/">返回游戏库</Link>
        </div>
      </section>
    </main>
  );
}
