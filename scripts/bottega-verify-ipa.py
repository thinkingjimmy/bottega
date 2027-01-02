"""[INPUT]: The EAS release directory, desktop version, commit and signing team.
[OUTPUT]: A checksum receipt for the signed application and both extensions.
[POS]: macOS verification before App Store Connect credentials become available.
[PROTOCOL]: Update this header when making changes.
"""

import datetime
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile
import zipfile


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def run(*args, cwd=None):
    return subprocess.run(args, capture_output=True, check=True, cwd=cwd)


def verify_target(target, directory, version, number, team):
    info = plistlib.loads((target / "Info.plist").read_bytes())
    identifier = info["CFBundleIdentifier"]
    require(
        info["CFBundleShortVersionString"] == version
        and info["CFBundleVersion"] == number
        and sorted(info["UIDeviceFamily"]) == [1, 2],
        "Unexpected target version, build or supported device families.",
    )
    signature = run(
        "codesign", "-d", "--verbose=4", "--extract-certificates", target, cwd=directory
    ).stderr
    require(
        re.search(rb"Authority=(?:iPhone|Apple) Distribution:", signature)
        and b"Authority=Apple Root CA" in signature
        and b"TeamIdentifier=" + team.encode() in signature.splitlines(),
        "Expected an Apple distribution signature from the release team.",
    )
    profile = plistlib.loads(
        run("security", "cms", "-D", "-i", target / "embedded.mobileprovision").stdout
    )
    entitlements = profile["Entitlements"]
    require(
        (directory / "codesign0").read_bytes() in profile["DeveloperCertificates"]
        and profile["ExpirationDate"] > datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
        and "ProvisionedDevices" not in profile
        and not profile.get("ProvisionsAllDevices")
        and not entitlements.get("get-task-allow")
        and entitlements["com.apple.developer.team-identifier"] == team
        and entitlements["application-identifier"].endswith("." + identifier),
        "Invalid App Store provisioning profile.",
    )
    return identifier


def verify(directory, version, commit):
    build = json.loads((directory / "build.json").read_text())
    number = build["buildNumber"]
    team = os.environ["APPLE_TEAM_ID"]
    require(
        re.fullmatch(r"\d+\.\d+\.\d+", version)
        and re.fullmatch(r"[a-f0-9]{40}", commit)
        and re.fullmatch(r"[1-9]\d*", number)
        and build["commit"] == commit and build["version"] == version
        and run("git", "rev-parse", "--verify", f"refs/tags/v{version}^{{commit}}").stdout.decode().strip() == commit,
        "The IPA must come from the published desktop tag.",
    )
    ipa = directory / f"Bottega-{version}-{number}.ipa"
    expected = dict(re.findall(
        r"^(T3CODE_RELAY_URL|T3CODE_CLERK_PUBLISHABLE_KEY)=(.+)$",
        run("git", "show", f"{commit}:.env.example").stdout.decode(), re.MULTILINE
    ))
    with zipfile.ZipFile(ipa) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)) and archive.testzip() is None, "Invalid IPA archive.")
        config = json.loads(archive.read("Payload/Bottega.app/EXConstants.bundle/app.config"))
        extra = config["extra"]
        require(
            config["version"] == version and extra["appVariant"] == "production"
            and config["updates"]["enabled"] is False
            and extra["relay"]["url"] == expected["T3CODE_RELAY_URL"]
            and extra["clerk"]["publishableKey"] == expected["T3CODE_CLERK_PUBLISHABLE_KEY"]
            and extra["clerk"]["publishableKey"].startswith("pk_live_")
            and extra["clerk"]["jwtTemplate"] == "@session"
            and extra["eas"]["projectId"] == "f4df513f-8b5f-4f65-a662-ccf1dc226f4f",
            "Unexpected production configuration.",
        )
    with tempfile.TemporaryDirectory() as scratch:
        root = Path(scratch)
        run("ditto", "-x", "-k", ipa, root)
        app = root / "Payload/Bottega.app"
        run("codesign", "--verify", "--deep", "--strict", app)
        bundle = "app.getbottega.mobile"
        require(verify_target(app, root, version, number, team) == bundle, "Unexpected iOS app.")
        extensions = sorted(
            verify_target(target, root, version, number, team)
            for target in (app / "PlugIns").glob("*.appex")
        )
        require(extensions == [bundle + ".sharing", bundle + ".widgets"], "Unexpected extensions.")
    build["sha256"] = hashlib.sha256(ipa.read_bytes()).hexdigest()
    with (directory / "verified.json").open("x") as receipt:
        json.dump(build, receipt)
    print(f"Verified Bottega {version} ({number}), sharing and widgets.")


if __name__ == "__main__":
    verify(Path(sys.argv[1]).resolve(), sys.argv[2], sys.argv[3])
