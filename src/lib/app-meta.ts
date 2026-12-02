import packageJson from "../../package.json";

/**
 * 应用元信息。
 *
 * `version` 直接读 `package.json`（构建期被 Turbopack 内联），
 * 避免在代码里手写版本号导致与 `package.json` 漂移。
 */
export const APP_VERSION: string = packageJson.version;
export const APP_NAME = "Personal OS";
