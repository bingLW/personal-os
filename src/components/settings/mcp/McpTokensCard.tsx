"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getJson } from "@/lib/api/client";
import type { McpTokenListDto } from "@/modules/mcp/schemas";
import { McpTokenCreateForm } from "./McpTokenCreateForm";
import { McpTokenList } from "./McpTokenList";
import { McpTokenSecretReveal } from "./McpTokenSecretReveal";

/**
 * 设置页「Agent / MCP 接入」卡片（Phase B）。
 *
 * 结构：状态加载（本文件） + 创建表单 / 一次性明文展示 / 列表 / 撤销确认
 * （`McpTokenCreateForm` / `McpTokenSecretReveal` / `McpTokenList`）。
 *
 * 约定：
 * - Token 明文只在创建成功后展示一次，「我已保存」确认后从内存清除；
 * - 所有错误只显示服务端 `fieldErrors` / `message`，前端不自造校验文案；
 * - 401 一律跳登录页（与会话失效的既有处理一致）。
 */
export function McpTokensCard() {
  const router = useRouter();
  const [tokens, setTokens] = useState<McpTokenListDto[] | null>(null);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [secretName, setSecretName] = useState("");
  const [needLogin, setNeedLogin] = useState(false);

  async function reload(): Promise<boolean> {
    const result = await getJson<{ tokens: McpTokenListDto[] }>("/api/settings/mcp-tokens");
    if (result.ok) {
      setTokens(result.data.tokens);
      return true;
    }
    if (result.status === 401) {
      setNeedLogin(true);
    } else {
      setError(result.message);
    }
    return false;
  }

  useEffect(() => {
    let cancelled = false;
    void getJson<{ tokens: McpTokenListDto[] }>("/api/settings/mcp-tokens").then((result) => {
      if (cancelled) {
        return;
      }
      if (result.ok) {
        setTokens(result.data.tokens);
      } else if (result.status === 401) {
        setNeedLogin(true);
      } else {
        setError(result.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (needLogin) {
    router.replace("/login");
    return null;
  }

  return (
    <div className="space-y-6">
      <p className="text-ink-muted text-sm leading-relaxed">
        为每个外部 Agent（WorkBuddy、OpenClaw 等）签发独立的只读 Token。Token 明文只在创建时
        显示一次；数据库只保存摘要，无法找回，丢失请撤销后重建。MCP 服务默认关闭，需在部署环境
        启用后 Token 才会生效。
      </p>

      {secret !== null ? (
        <McpTokenSecretReveal
          name={secretName}
          secret={secret}
          onConfirmed={() => {
            setSecret(null);
            setSecretName("");
          }}
        />
      ) : (
        <McpTokenCreateForm
          onCreated={(payload) => {
            setSecret(payload.secret);
            setSecretName(payload.token.name);
            void reload();
          }}
        />
      )}

      {error === "" ? null : (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}

      <McpTokenList
        tokens={tokens}
        onRevoked={() => {
          void reload();
        }}
      />
    </div>
  );
}
