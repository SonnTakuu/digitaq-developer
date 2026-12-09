"""Build an isolated simulator probe against unchanged host sources + built ShellKit.
Run Debug xcodebuild first. Never installs or changes the product's identity/signing.
"""
import pathlib
import plistlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[3]
PRODUCTS = ROOT / 'build/Build/Products/Debug-iphonesimulator'
APP = ROOT / 'evidence/T112Probe.app'
APP.mkdir(parents=True, exist_ok=True)
info = {
    'CFBundleIdentifier': 'life.digitaq.t112.probe',
    'CFBundleExecutable': 'T112Probe', 'CFBundleName': 'T112 Probe',
    'CFBundleVersion': '1', 'CFBundleShortVersionString': '0.1.0',
    'CFBundlePackageType': 'APPL', 'MinimumOSVersion': '27.2',
    'UIDeviceFamily': [1], 'DDHost': '127.0.0.1',
    'NSAppTransportSecurity': {'NSAllowsLocalNetworking': True, 'NSAllowsArbitraryLoads': True},
    'CFBundleURLTypes': [{'CFBundleURLSchemes': ['t112probe']}],
    'UILaunchScreen': {}, 'UIApplicationSceneManifest': {'UIApplicationSupportsMultipleScenes': False},
}
(APP / 'Info.plist').write_bytes(plistlib.dumps(info))
from fixture import HTML
(APP / 'web').mkdir(exist_ok=True)
(APP / 'web/index.html').write_bytes(HTML)
sdk = subprocess.check_output(['xcrun', '--sdk', 'iphonesimulator', '--show-sdk-path'], text=True).strip()
sources = [str(p) for p in (ROOT / 'ios/DigitaqDev').rglob('*.swift') if p.name != 'DigitaqDevApp.swift']
sources += [str(p) for p in (ROOT / 'ios/Shared').glob('*.swift')]
sources += [str(p) for p in (ROOT / 'ios/WatchShared').glob('*.swift')]
subprocess.run(['xcrun', 'swiftc', '-D', 'DEBUG', '-sdk', sdk, '-target', 'arm64-apple-ios27.2-simulator',
                '-I', str(PRODUCTS), '-module-name', 'T112Probe', '-o', str(APP/'T112Probe'),
                *sources, str(pathlib.Path(__file__).with_name('Probe.swift')), str(PRODUCTS/'DigitaqShellKit.o')], check=True)
subprocess.run(['codesign', '--force', '--sign', '-', str(APP)], check=True)
print(APP)
