"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Spinner } from "@/components/ui/Spinner";
import { postJsonData, type FieldErrors } from "@/lib/api/client";
import { cx } from "@/lib/cx";
import { MCP_SCOPES, MCP_SCOPE_LABELS, type McpScope } from "@/modules/mcp/scopes";
import type { McpTokenCreatedDto } from "@/modules/mcp/schemas";

/**
 * Token 创建表单。
 *
 * - 名称 1–50 字符；8 个 scope 复选框（`<label>` 整行可点、`min-h-11` 触控高度）；
 * - 有效期可选（YYYY-MM-DD）；提交后由父组件接管「一次性明文」展示；
 * - 错误只显示服务端 `fieldErrors`（zod / 服务层校验），前端不重复校验。
 */
export function McpTokenCreateForm({
  onCreated,
}: {
  onCreated: (payload: McpTokenCreatedDto) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Set<McpScope>>(new Set(["read:overview"]));
  const [expiresAt, setExpiresAt] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  function toggleScope(scope: McpScope): void {
    setScopes((previous) => {
      const next = new Set(previous);
      if (next.has(scope)) {
        next.delete(scope);
      } else {
        next.add(scope);
      }
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setFieldErrors({});
    setFormError("");

    const body: Record<string, unknown> = {
      name,
      scopes: [...scopes],
      ...(expiresAt === "" ? {} : { expiresAt: `${expiresAt}T23:59:59Z` }),
    };

    const result = await postJsonData<McpTokenCreatedDto>("/api/settings/mcp-tokens", body);
    setBusy(false);

    if (!result.ok) {
      if (result.status === 401) {
        router.replace("/login");
        return;
      }
      if (result.fieldErrors !== undefined) {
        setFieldErrors(result.fieldErrors);
      }
      setFormError(result.fieldErrors === undefined ? result.message : "");
      return;
    }

    setName("");
    setScopes(new Set(["read:overview"]));
    setExpiresAt("");
    onCreated(result.data);
  }

  const nameError = fieldErrors["name"]?.[0];
  const scopesError = fieldErrors["scopes"]?.[0];
  const expiresError = fieldErrors["expiresAt"]?.[0];

  return (
    <form className="space-y-5" onSubmit={handleSubmit} noValidate>
      <Field label="名称" hint="例如 OpenClaw-Mac、WorkBuddy，用于区分客户端。" required error={nameError}>
        {(control) => (
          <Input
            {...control}
            name="name"
            value={name}
            maxLength={50}
            placeholder="OpenClaw-Mac"
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>

      <fieldset className="space-y-1.5" disabled={busy}>
        <legend className="text-ink block text-sm font-medium">
          访问范围
          <span className="text-danger ml-0.5" aria-hidden="true">
            *
          </span>
        </legend>
        <p className="text-ink-subtle text-xs leading-relaxed">
          全部为只读权限。可多选；撤销 Token 或关闭单个范围请重建 Token。
        </p>
        <div className="mt-2 grid gap-1 sm:grid-cols-2">
          {MCP_SCOPES.map((scope) => {
            const checked = scopes.has(scope);
            return (
              <label
                key={scope}
                className={cx(
                  "border-border bg-surface flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 text-sm transition-colors",
                  "has-[:focus-visible]:outline-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2",
                  checked ? "border-accent bg-accent-soft text-accent font-medium" : "text-ink",
                )}
              >
                <input
                  type="checkbox"
                  name="scopes"
                  value={scope}
                  checked={checked}
                  onChange={() => toggleScope(scope)}
                  className="size-4"
                />
                <span className="flex flex-col min-w-0">
                  <span className="truncate">{MCP_SCOPE_LABELS[scope]}</span>
                  <span className="text-ink-subtle truncate font-mono text-xs">{scope}</span>
                </span>
              </label>
            );
          })}
        </div>
        {scopesError === undefined ? null : (
          <p role="alert" className="text-danger text-xs leading-relaxed">
            {scopesError}
          </p>
        )}
      </fieldset>

      <Field
        label="有效期（可选）"
        hint="留空表示永不过期。按当天结束时计算。"
        error={expiresError}
      >
        {(control) => (
          <Input
            {...control}
            name="expiresAt"
            type="date"
            value={expiresAt}
            disabled={busy}
            onChange={(event) => setExpiresAt(event.target.value)}
          />
        )}
      </Field>

      {formError === "" ? null : (
        <p role="alert" className="text-danger text-sm leading-relaxed">
          {formError}
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "创建中…" : "创建 Token"}
        </Button>
        {busy ? <Spinner label="正在创建 Token" /> : null}
      </div>
    </form>
  );
}
