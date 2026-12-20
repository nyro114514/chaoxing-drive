"""Build an allowlisted Windows portable ZIP without user state."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import urllib.request
from uuid import uuid4
import zipfile

ROOT = Path(__file__).resolve().parent.parent
APP_FILES = [
    "server.js", "package.json", "package-lock.json", "start.ps1", "启动课件库.vbs",
    "使用说明.md", "THIRD_PARTY_NOTICES.md",
    "lib/bank-export.js", "lib/chaoxing.js", "lib/download.js", "lib/parse.js",
    "lib/question-bank.js", "lib/session-store.js",
    "public/app.js", "public/favicon.svg", "public/index.html", "public/paths.js", "public/style.css",
]
FORBIDDEN_FILES = {
    "session.dpapi", "storage_state.json", "cookies", "login data", "history.json",
    "catalog.json", "question-banks.json", "config.json", ".env", ".npmrc",
}


def sha256(file: Path) -> str:
    h = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--desktop", type=Path, required=True)
    parser.add_argument("--node", type=Path, required=True)
    args = parser.parse_args()
    node = args.node.resolve(strict=True)
    version = subprocess.check_output([str(node), "--version"], text=True).strip()
    if not re.fullmatch(r"v\d+\.\d+\.\d+", version):
        raise RuntimeError("Unexpected Node.js version")
    app_name = "学习通课件库-便携纯净版"
    staging = ROOT / "dist" / ("clean-" + uuid4().hex[:10]) / app_name
    staging.mkdir(parents=True, exist_ok=False)
    for relative in APP_FILES:
        source = ROOT / relative
        if source.is_symlink() or not source.is_file():
            raise RuntimeError("Invalid allowlisted source: " + relative)
        destination = staging / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)
    for source in (ROOT / "node_modules").rglob("*"):
        if source.is_symlink():
            raise RuntimeError("Dependency links must not be packaged")
        if not source.is_file():
            continue
        if source.name.casefold() in FORBIDDEN_FILES or source.suffix.casefold() == ".log":
            raise RuntimeError("Forbidden dependency file: " + source.name)
        relative = source.relative_to(ROOT)
        destination = staging / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)
    runtime = staging / "runtime"
    runtime.mkdir()
    shutil.copy2(node, runtime / "node.exe")
    license_url = f"https://raw.githubusercontent.com/nodejs/node/{version}/LICENSE"
    with urllib.request.urlopen(license_url, timeout=30) as response:
        license_text = response.read()
    if not license_text.startswith(b"Node.js is licensed"):
        raise RuntimeError("Node.js license verification failed")
    (runtime / "LICENSE.txt").write_bytes(license_text)
    (staging / "portable.flag").write_text("portable\n", encoding="ascii")
    readme = f"""学习通课件库 · 便携纯净版（Windows x64）

使用方法
1. 将压缩包完整解压到可写目录，不要在压缩包内直接运行。
2. 双击“启动课件库.vbs”，或右键 start.ps1 选择“使用 PowerShell 运行”。
3. 在网页中点击“登录学习通”，使用自己的账号扫码或登录。
4. 网页左下角“关闭本地服务”可以停止后台；仅关闭网页不会停止下载。

已包含 Node.js {version} 和运行依赖，无需安装 Node.js、npm 或编译。
登录功能使用电脑上的 Edge 或 Chrome 浏览器。

纯净与数据隔离
此包不包含任何账号登录会话、Cookie、头像、课程缓存、下载记录、作业题库或个人设置。
启动后使用本目录下独立的 data 文件夹和 18764 端口，不复用原版的登录数据或服务。
首次使用时需要自己登录。portable.flag 是隔离标记，请保留。
登录后的 data 文件夹会含本机个人数据；以后分享程序时不要把 data 文件夹打包。
已下载文件不属于程序安装包，不会因清除记录或退出账号而删除。

功能说明见“使用说明.md”。便携版的数据和日志路径以本文件为准：均位于本目录 data/。
第三方许可证见 THIRD_PARTY_NOTICES.md、node_modules 内各包许可证及 runtime/LICENSE.txt。
打包文件哈希见 MANIFEST.sha256；清单仅使用包内相对路径。
"""
    (staging / "README-先读我.txt").write_text(readme, encoding="utf-8-sig")
    files = sorted(p for p in staging.rglob("*") if p.is_file())
    personal_paths = {str(Path.home()), str(Path.home()).replace("\\", "/")}
    username = os.environ.get("USERNAME", "")
    for file in files:
        relative = file.relative_to(staging)
        if file.name.casefold() in FORBIDDEN_FILES or relative.parts[0] in {"data", "research", "test", "test-output", ".git", "downloads"}:
            raise RuntimeError("Personal or development file included: " + relative.as_posix())
        if relative.parts[0] not in {"node_modules", "runtime"}:
            text = file.read_text(encoding="utf-8-sig")
            if any(value.casefold() in text.casefold() for value in personal_paths):
                raise RuntimeError("Personal home path in: " + relative.as_posix())
            if username and re.search(r"(?<![\w])" + re.escape(username) + r"(?![\w])", text, re.I):
                raise RuntimeError("Personal username in: " + relative.as_posix())
    manifest = "".join(f"{sha256(file)}  {file.relative_to(staging).as_posix()}\n" for file in files)
    (staging / "MANIFEST.sha256").write_text(manifest, encoding="utf-8")
    args.desktop.mkdir(parents=True, exist_ok=True)
    archive = args.desktop / (app_name + "-2026-12-03.zip")
    if archive.exists():
        archive = args.desktop / (app_name + "-2026-12-03-" + uuid4().hex[:6] + ".zip")
    with zipfile.ZipFile(archive, "x", zipfile.ZIP_DEFLATED, compresslevel=6) as bundle:
        for file in sorted(p for p in staging.rglob("*") if p.is_file()):
            bundle.write(file, app_name + "/" + file.relative_to(staging).as_posix())
    with zipfile.ZipFile(archive) as bundle:
        if bundle.testzip() is not None:
            raise RuntimeError("ZIP CRC failed")
        if len(bundle.namelist()) != len(files) + 1:
            raise RuntimeError("ZIP manifest mismatch")
    result = {"archive": str(archive), "staging": str(staging), "files": len(files) + 1,
              "size_mb": round(archive.stat().st_size / 1024 / 1024, 2), "sha256": sha256(archive),
              "node": version, "personal_data_included": False, "zip_crc": "PASS"}
    report = ROOT / "test-output" / "clean-package.json"
    report.parent.mkdir(exist_ok=True)
    report.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
