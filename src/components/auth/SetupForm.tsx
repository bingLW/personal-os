"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Spinner } from "@/components/ui/Spinner";
import { postJson } from "@/lib/api/client";

type FieldErrors = { email?: string; password?: string };

export type SetupFormProps = {
  /** 首次初始化时的默认时区，来自 `DEFAULT_TIMEZONE`；后续可在设置页修改。 */
  defaultTimezone: string;
};

/**
 * 首次初始化表单（单所有者）。
 *
 * 无障碍：每个输入都有 `label`、错误用 `role="alert"` + `aria-describedby` 关联；
 * 提交中禁用按钮并显示 loading，防止重复提交（服务端另有唯一约束兜底）。
 */
export function SetupForm({ defaultTimezone }: SetupFormProps) {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  /** 客户端先做一遍基础校验，给出具体中文提示；服务端仍会完整校验。 */
  function validate(): FieldErrors {
    const next: FieldErrors = {};

    const trimmedEmail = email.trim();
    if (trimmedEmail === "") {
      next.email = "请输入邮箱";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      next.email = "邮箱格式不正确";
    }

    if (password === "") {
      next.password = "请输入密码";
    } else if (password.length < 12) {
      next.password = "密码至少 12 个字符";
    } else if (password.length > 128) {
      next.password = "密码最多 128 个字符";
    }

    return next;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pending) {
      return;
    }

    const nextErrors = validate();
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setPending(true);
    const result = await postJson("/api/auth/setup", {
      email: email.trim(),
      password,
    });

    if (!result.ok) {
      setPending(false);
      setFormError(result.message);
      return;
    }

    // 成功后保持 pending，避免跳转过程中的重复提交
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <Card
      title="初始化 Personal OS"
      description="这是唯一一次创建所有者账号的机会，初始化完成后此入口永久关闭。"
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <Field label="邮箱" error={errors.email} required>
          {(control) => (
            <Input
              {...control}
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              placeholder="owner@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={pending}
            />
          )}
        </Field>

        <Field label="密码" hint="至少 12 个字符，不能与邮箱相同。" error={errors.password} required>
          {(control) => (
            <Input
              {...control}
              type="password"
              name="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={pending}
            />
          )}
        </Field>

        <p className="text-ink-subtle text-xs leading-relaxed">
          时区默认使用 <span className="text-ink-muted font-medium">{defaultTimezone}</span>
          ，初始化后可在设置页修改。
        </p>

        {formError === null ? null : (
          <p role="alert" className="bg-danger-soft text-danger rounded-md px-3 py-2 text-sm">
            {formError}
          </p>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={pending} aria-busy={pending}>
          {pending ? <Spinner label="正在创建账号" /> : null}
          {pending ? "正在创建…" : "创建账号并进入"}
        </Button>
      </form>
    </Card>
  );
}
