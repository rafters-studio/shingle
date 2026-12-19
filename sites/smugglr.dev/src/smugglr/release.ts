import type { InstallRelease } from "@/components/install.types";

const version = "0.7.0";

/** smugglr's current release, as its GitHub release page lists it. */
export const smugglrRelease: InstallRelease = {
  product: "smugglr",
  version,
  // smugglr.dev/install redirects to smugglr's install.sh (public/_redirects).
  command: "curl -fsSL https://smugglr.dev/install | bash",
  path: "says how to add that directory to PATH when it is not on it",
  installs: "~/.local/bin/smugglr",
  release: `https://github.com/rafters-studio/smugglr/releases/tag/v${version}`,
  downloads: `https://github.com/rafters-studio/smugglr/releases/download/v${version}/`,
  platforms: [
    {
      os: "macOS",
      builds: [
        { arch: "Apple silicon", file: "smugglr-aarch64-apple-darwin.tar.gz" },
        { arch: "Intel", file: "smugglr-x86_64-apple-darwin.tar.gz" },
      ],
    },
    {
      os: "Linux",
      builds: [
        { arch: "x86_64", file: "smugglr-x86_64-unknown-linux-gnu.tar.gz" },
        { arch: "arm64", file: "smugglr-aarch64-unknown-linux-gnu.tar.gz" },
      ],
    },
    {
      os: "Windows",
      // smugglr.dev/install.ps1 redirects to smugglr's install.ps1 (public/_redirects).
      command: "irm https://smugglr.dev/install.ps1 | iex",
      note: "Puts smugglr.exe in $HOME\\.local\\bin. $env:SMUGGLR_VERSION installs a tag.",
      builds: [{ arch: "x86_64", file: "smugglr-x86_64-pc-windows-msvc.zip" }],
    },
  ],
};
