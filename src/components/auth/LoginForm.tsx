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

/** 登录表单。凭据错误统一提示"邮箱或密码不正确"，不区分具体原因。 */
export function LoginForm() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    if (email.trim() === "") {
      next.email = "请输入邮箱";
    }
    if (password === "") {
      next.password = "请输入密码";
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
    const result = await postJson("/api/auth/login", {
      email: email.trim(),
      password,
    });

    if (!result.ok) {
      setPending(false);
      setFormError(result.message);
      return;
    }

    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <Card title="登录" description="Personal OS 为单用户系统，不提供公开注册。">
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

        <Field label="密码" error={errors.password} required>
          {(control) => (
            <Input
              {...control}
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={pending}
            />
          )}
        </Field>

        {formError === null ? null : (
          <p role="alert" className="bg-danger-soft text-danger rounded-md px-3 py-2 text-sm">
            {formError}
          </p>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={pending} aria-busy={pending}>
          {pending ? <Spinner label="正在登录" /> : null}
          {pending ? "正在登录…" : "登录"}
        </Button>
      </form>
    </Card>
  );
}
