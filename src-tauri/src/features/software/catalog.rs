//! The software the app knows by name: how news and CISA's list name it, where its vulnerabilities and support
//! dates are published, which vendor feed reports on its security, and how to find it on a computer or in a project.

/// One product of the catalog.
#[derive(Debug)]
pub struct Entry {
    pub id: &'static str,
    pub name: &'static str,
    /// app | tool | platform | service
    pub kind: &'static str,
    /// Words that, used in a report, make it about this product. Matched whole and case-insensitive, unless they
    /// start with an upper-case letter and could be an ordinary word, which are matched as written (see `exact`).
    pub names: &'static [&'static str],
    /// Names matched only as written, for products whose name is also a word ("Slack", "Git").
    pub exact: &'static [&'static str],
    /// (vendor, part of the product) as CISA's list of exploited vulnerabilities writes them; an empty part
    /// matches every product of the vendor.
    pub kev: &'static [(&'static str, &'static str)],
    /// `vendor:product` of its CPE name, for the National Vulnerability Database.
    pub cpe: Option<&'static str>,
    /// (ecosystem, package) in OSV, for open-source products.
    pub osv: Option<(&'static str, &'static str)>,
    /// Its product id on endoflife.date.
    pub eol: Option<&'static str>,
    /// (feed URL, whether every item is about security). Items of a general feed count when they speak of security.
    pub feed: Option<(&'static str, bool)>,
    /// macOS app bundles it installs.
    pub apps: &'static [&'static str],
    /// A command that prints its version, with its arguments.
    pub cli: Option<(&'static str, &'static [&'static str])>,
}

const fn entry(id: &'static str, name: &'static str, kind: &'static str) -> Entry {
    Entry { id, name, kind, names: &[], exact: &[], kev: &[], cpe: None, osv: None, eol: None, feed: None, apps: &[], cli: None }
}

/// Every product the app knows, by kind and then by name.
pub static CATALOG: &[Entry] = &[
    // Password managers and security tools
    Entry {
        names: &["1Password", "AgileBits"],
        cpe: Some("1password:1password"),
        feed: Some(("https://releases.1password.com/index.xml", false)),
        apps: &["1Password.app", "1Password 7.app"],
        cli: Some(("op", &["--version"])),
        ..entry("1password", "1Password", "app")
    },
    Entry {
        names: &["Bitwarden"],
        cpe: Some("bitwarden:bitwarden"),
        apps: &["Bitwarden.app"],
        cli: Some(("bw", &["--version"])),
        ..entry("bitwarden", "Bitwarden", "app")
    },
    Entry { names: &["LastPass"], cpe: Some("lastpass:lastpass"), apps: &["LastPass.app"], ..entry("lastpass", "LastPass", "app") },
    Entry { names: &["KeePassXC", "KeePass"], cpe: Some("keepassxc:keepassxc"), apps: &["KeePassXC.app"], ..entry("keepassxc", "KeePassXC", "app") },
    Entry {
        names: &["Tailscale"],
        cpe: Some("tailscale:tailscale"),
        osv: Some(("Go", "tailscale.com")),
        feed: Some(("https://tailscale.com/security-bulletins/index.xml", true)),
        apps: &["Tailscale.app"],
        cli: Some(("tailscale", &["version"])),
        ..entry("tailscale", "Tailscale", "app")
    },
    Entry { names: &["OpenVPN"], cpe: Some("openvpn:openvpn"), apps: &["OpenVPN Connect.app", "Tunnelblick.app"], ..entry("openvpn", "OpenVPN", "app") },
    // Browsers
    Entry {
        names: &["Google Chrome", "Chromium"],
        exact: &["Chrome"],
        kev: &[("Google", "Chromium"), ("Google", "Chrome")],
        cpe: Some("google:chrome"),
        eol: Some("chrome"),
        feed: Some(("https://chromereleases.googleblog.com/feeds/posts/default", false)),
        apps: &["Google Chrome.app"],
        ..entry("chrome", "Google Chrome", "app")
    },
    Entry {
        names: &["Firefox"],
        kev: &[("Mozilla", "Firefox")],
        cpe: Some("mozilla:firefox"),
        eol: Some("firefox"),
        apps: &["Firefox.app"],
        ..entry("firefox", "Firefox", "app")
    },
    Entry { names: &["Brave browser"], cpe: Some("brave:brave"), apps: &["Brave Browser.app"], ..entry("brave", "Brave", "app") },
    Entry {
        names: &["Microsoft Edge"],
        kev: &[("Microsoft", "Edge")],
        cpe: Some("microsoft:edge_chromium"),
        apps: &["Microsoft Edge.app"],
        ..entry("edge", "Microsoft Edge", "app")
    },
    // Communication and office
    Entry {
        exact: &["Slack"],
        cpe: Some("slack:slack"),
        feed: Some(("https://slack.com/intl/en-gb/release-notes/mac/rss", false)),
        apps: &["Slack.app"],
        ..entry("slack", "Slack", "app")
    },
    Entry {
        names: &["Zoom Workplace", "Zoom client", "Zoom app", "Zoom Video"],
        cpe: Some("zoom:zoom"),
        apps: &["zoom.us.app"],
        ..entry("zoom", "Zoom", "app")
    },
    Entry {
        names: &["Microsoft Teams"],
        cpe: Some("microsoft:teams"),
        apps: &["Microsoft Teams.app", "Microsoft Teams (work or school).app"],
        ..entry("teams", "Microsoft Teams", "app")
    },
    Entry {
        names: &["Signal Desktop", "Signal app", "Signal messenger"],
        cpe: Some("signal:signal-desktop"),
        apps: &["Signal.app"],
        ..entry("signal", "Signal", "app")
    },
    Entry { names: &["WhatsApp"], kev: &[("WhatsApp", "")], cpe: Some("whatsapp:whatsapp"), apps: &["WhatsApp.app"], ..entry("whatsapp", "WhatsApp", "app") },
    Entry { names: &["Telegram"], cpe: Some("telegram:telegram_desktop"), apps: &["Telegram.app"], ..entry("telegram", "Telegram", "app") },
    Entry { names: &["Discord"], cpe: Some("discord:discord"), apps: &["Discord.app"], ..entry("discord", "Discord", "app") },
    Entry {
        names: &["Microsoft Office", "Microsoft Word", "Microsoft Excel", "Microsoft Outlook", "Microsoft 365"],
        kev: &[("Microsoft", "Office"), ("Microsoft", "Word"), ("Microsoft", "Excel"), ("Microsoft", "Outlook")],
        cpe: Some("microsoft:365_apps"),
        apps: &["Microsoft Word.app", "Microsoft Excel.app", "Microsoft Outlook.app"],
        ..entry("office", "Microsoft Office", "app")
    },
    Entry {
        names: &["Adobe Acrobat", "Acrobat Reader", "Adobe Reader"],
        kev: &[("Adobe", "Acrobat"), ("Adobe", "Reader")],
        cpe: Some("adobe:acrobat_reader_dc"),
        apps: &["Adobe Acrobat Reader.app", "Adobe Acrobat Reader DC.app", "Adobe Acrobat.app"],
        ..entry("acrobat", "Adobe Acrobat", "app")
    },
    Entry { names: &["Notion"], cpe: Some("notion:notion"), apps: &["Notion.app"], ..entry("notion", "Notion", "app") },
    Entry { names: &["WinRAR"], kev: &[("RARLAB", "")], cpe: Some("rarlab:winrar"), ..entry("winrar", "WinRAR", "app") },
    Entry { names: &["7-Zip"], kev: &[("7-Zip", "")], cpe: Some("7-zip:7-zip"), cli: Some(("7z", &["i"])), ..entry("7zip", "7-Zip", "app") },
    // Developer tools
    Entry {
        names: &["Visual Studio Code", "VS Code", "VSCode"],
        cpe: Some("microsoft:visual_studio_code"),
        apps: &["Visual Studio Code.app"],
        cli: Some(("code", &["--version"])),
        ..entry("vscode", "Visual Studio Code", "app")
    },
    Entry { names: &["Cursor IDE", "Cursor editor", "Cursor AI"], apps: &["Cursor.app"], ..entry("cursor", "Cursor", "app") },
    Entry {
        names: &["JetBrains", "IntelliJ"],
        kev: &[("JetBrains", "")],
        cpe: Some("jetbrains:intellij_idea"),
        apps: &["IntelliJ IDEA.app", "IntelliJ IDEA Ultimate.app", "IntelliJ IDEA CE.app"],
        ..entry("intellij", "IntelliJ IDEA", "app")
    },
    Entry { names: &["Postman"], cpe: Some("postman:postman"), apps: &["Postman.app"], ..entry("postman", "Postman", "app") },
    Entry { names: &["iTerm2"], cpe: Some("iterm2:iterm2"), apps: &["iTerm.app"], ..entry("iterm2", "iTerm2", "app") },
    Entry {
        names: &["Wireshark"],
        cpe: Some("wireshark:wireshark"),
        apps: &["Wireshark.app"],
        cli: Some(("tshark", &["--version"])),
        ..entry("wireshark", "Wireshark", "app")
    },
    Entry {
        names: &["VirtualBox"],
        kev: &[("Oracle", "VirtualBox")],
        cpe: Some("oracle:vm_virtualbox"),
        apps: &["VirtualBox.app"],
        ..entry("virtualbox", "VirtualBox", "app")
    },
    Entry { exact: &["Git"], cpe: Some("git-scm:git"), eol: Some("git"), cli: Some(("git", &["--version"])), ..entry("git", "Git", "tool") },
    Entry {
        names: &["GitHub CLI"],
        cpe: Some("github:cli"),
        osv: Some(("Go", "github.com/cli/cli/v2")),
        cli: Some(("gh", &["--version"])),
        ..entry("gh", "GitHub CLI", "tool")
    },
    Entry { names: &["GitHub Desktop"], cpe: Some("github:github_desktop"), apps: &["GitHub Desktop.app"], ..entry("github-desktop", "GitHub Desktop", "app") },
    Entry {
        names: &["OpenSSH"],
        kev: &[("OpenBSD", "OpenSSH")],
        cpe: Some("openbsd:openssh"),
        cli: Some(("ssh", &["-V"])),
        ..entry("openssh", "OpenSSH", "tool")
    },
    Entry {
        names: &["OpenSSL"],
        kev: &[("OpenSSL", "")],
        cpe: Some("openssl:openssl"),
        eol: Some("openssl"),
        cli: Some(("openssl", &["version"])),
        ..entry("openssl", "OpenSSL", "tool")
    },
    Entry { names: &["Homebrew"], cli: Some(("brew", &["--version"])), ..entry("homebrew", "Homebrew", "tool") },
    Entry {
        names: &["Ollama"],
        cpe: Some("ollama:ollama"),
        osv: Some(("Go", "github.com/ollama/ollama")),
        apps: &["Ollama.app"],
        cli: Some(("ollama", &["--version"])),
        ..entry("ollama", "Ollama", "tool")
    },
    Entry {
        names: &["Java SE", "OpenJDK", "Oracle JDK"],
        kev: &[("Oracle", "Java")],
        cpe: Some("oracle:jdk"),
        cli: Some(("java", &["-version"])),
        ..entry("java", "Java", "tool")
    },
    // Containers, infrastructure and their tools
    Entry {
        names: &["Docker Desktop"],
        kev: &[("Docker", "")],
        cpe: Some("docker:desktop"),
        feed: Some(("https://docs.docker.com/security/security-announcements/index.xml", true)),
        apps: &["Docker.app"],
        ..entry("docker-desktop", "Docker Desktop", "app")
    },
    Entry {
        names: &["Docker Engine", "Docker", "Moby"],
        cpe: Some("docker:docker"),
        eol: Some("docker-engine"),
        cli: Some(("docker", &["--version"])),
        ..entry("docker", "Docker Engine", "platform")
    },
    Entry {
        names: &["Kubernetes", "K8s", "kubelet", "kube-apiserver", "kubectl"],
        cpe: Some("kubernetes:kubernetes"),
        osv: Some(("Go", "k8s.io/kubernetes")),
        eol: Some("kubernetes"),
        feed: Some(("https://kubernetes.io/docs/reference/issues-security/official-cve-feed/feed.xml", true)),
        cli: Some(("kubectl", &["version", "--client"])),
        ..entry("kubernetes", "Kubernetes", "platform")
    },
    Entry {
        names: &["Helm chart", "Helm charts"],
        exact: &["Helm"],
        cpe: Some("helm:helm"),
        osv: Some(("Go", "helm.sh/helm/v3")),
        cli: Some(("helm", &["version", "--short"])),
        ..entry("helm", "Helm", "tool")
    },
    Entry {
        names: &["Terraform"],
        cpe: Some("hashicorp:terraform"),
        osv: Some(("Go", "github.com/hashicorp/terraform")),
        eol: Some("terraform"),
        feed: Some(("https://discuss.hashicorp.com/c/security/52.rss", true)),
        cli: Some(("terraform", &["version"])),
        ..entry("terraform", "Terraform", "tool")
    },
    Entry {
        names: &["HashiCorp Vault"],
        cpe: Some("hashicorp:vault"),
        osv: Some(("Go", "github.com/hashicorp/vault")),
        feed: Some(("https://discuss.hashicorp.com/c/security/52.rss", true)),
        cli: Some(("vault", &["version"])),
        ..entry("vault", "HashiCorp Vault", "platform")
    },
    Entry {
        names: &["Node.js", "NodeJS"],
        cpe: Some("nodejs:node.js"),
        eol: Some("nodejs"),
        feed: Some(("https://nodejs.org/en/feed/vulnerability.xml", true)),
        cli: Some(("node", &["--version"])),
        ..entry("nodejs", "Node.js", "platform")
    },
    Entry {
        names: &["PostgreSQL", "Postgres"],
        cpe: Some("postgresql:postgresql"),
        eol: Some("postgresql"),
        cli: Some(("psql", &["--version"])),
        ..entry("postgresql", "PostgreSQL", "platform")
    },
    Entry {
        names: &["Redis"],
        kev: &[("Redis", "")],
        cpe: Some("redis:redis"),
        eol: Some("redis"),
        cli: Some(("redis-server", &["--version"])),
        ..entry("redis", "Redis", "platform")
    },
    Entry { names: &["nginx"], cpe: Some("f5:nginx"), eol: Some("nginx"), cli: Some(("nginx", &["-v"])), ..entry("nginx", "nginx", "platform") },
    Entry {
        names: &["Apache HTTP Server", "Apache httpd"],
        kev: &[("Apache", "HTTP Server")],
        cpe: Some("apache:http_server"),
        eol: Some("apache-http-server"),
        ..entry("apache-httpd", "Apache HTTP Server", "platform")
    },
    Entry {
        names: &["Grafana"],
        kev: &[("Grafana", "Grafana"), ("Grafana Labs", "Grafana")],
        cpe: Some("grafana:grafana"),
        osv: Some(("Go", "github.com/grafana/grafana")),
        eol: Some("grafana"),
        feed: Some(("https://grafana.com/tags/security/index.xml", true)),
        ..entry("grafana", "Grafana", "platform")
    },
    Entry {
        names: &["Jenkins"],
        kev: &[("Jenkins", "")],
        cpe: Some("jenkins:jenkins"),
        eol: Some("jenkins"),
        feed: Some(("https://www.jenkins.io/security/advisories/rss.xml", true)),
        ..entry("jenkins", "Jenkins", "platform")
    },
    Entry {
        names: &["GitLab"],
        kev: &[("GitLab", "")],
        cpe: Some("gitlab:gitlab"),
        eol: Some("gitlab"),
        feed: Some(("https://about.gitlab.com/security-releases.xml", true)),
        ..entry("gitlab", "GitLab", "platform")
    },
    Entry {
        names: &["Confluence"],
        kev: &[("Atlassian", "Confluence")],
        cpe: Some("atlassian:confluence_server"),
        eol: Some("confluence"),
        ..entry("confluence", "Confluence", "platform")
    },
    Entry { names: &["Jira"], kev: &[("Atlassian", "Jira")], cpe: Some("atlassian:jira"), eol: Some("jira-software"), ..entry("jira", "Jira", "platform") },
    Entry {
        names: &["VMware ESXi", "ESXi", "vCenter"],
        kev: &[("VMware", ""), ("Broadcom", "VMware")],
        cpe: Some("vmware:esxi"),
        ..entry("vmware", "VMware ESXi and vCenter", "platform")
    },
    Entry {
        names: &["Fortinet", "FortiGate", "FortiOS"],
        kev: &[("Fortinet", "")],
        cpe: Some("fortinet:fortios"),
        ..entry("fortinet", "Fortinet FortiGate", "platform")
    },
    Entry { names: &["Ivanti"], kev: &[("Ivanti", "")], ..entry("ivanti", "Ivanti", "platform") },
    Entry { names: &["Citrix", "NetScaler"], kev: &[("Citrix", "")], ..entry("citrix", "Citrix NetScaler", "platform") },
    Entry {
        names: &["Exchange Server"],
        kev: &[("Microsoft", "Exchange")],
        cpe: Some("microsoft:exchange_server"),
        ..entry("exchange", "Microsoft Exchange", "platform")
    },
    // Operating systems
    Entry {
        names: &["macOS"],
        kev: &[("Apple", "macOS"), ("Apple", "Multiple Products")],
        cpe: Some("apple:macos"),
        eol: Some("macos"),
        ..entry("macos", "macOS", "platform")
    },
    Entry {
        names: &["Microsoft Windows", "Windows 10", "Windows 11"],
        kev: &[("Microsoft", "Windows"), ("Microsoft", "Win32k")],
        eol: Some("windows"),
        feed: Some(("https://api.msrc.microsoft.com/update-guide/rss", true)),
        ..entry("windows", "Windows", "platform")
    },
    // Services
    Entry { names: &["AWS", "Amazon Web Services"], cli: Some(("aws", &["--version"])), ..entry("aws", "Amazon Web Services", "service") },
    Entry { names: &["Google Cloud", "GCP"], cli: Some(("gcloud", &["--version"])), ..entry("gcp", "Google Cloud", "service") },
    Entry { names: &["Microsoft Azure", "Azure"], cli: Some(("az", &["version"])), ..entry("azure", "Microsoft Azure", "service") },
    Entry {
        names: &["Cloudflare"],
        feed: Some(("https://blog.cloudflare.com/tag/security/rss/", true)),
        cli: Some(("wrangler", &["--version"])),
        ..entry("cloudflare", "Cloudflare", "service")
    },
    Entry { names: &["GitHub Actions", "GitHub.com"], ..entry("github", "GitHub", "service") },
    Entry { names: &["Okta"], ..entry("okta", "Okta", "service") },
    Entry { names: &["Vercel"], cli: Some(("vercel", &["--version"])), ..entry("vercel", "Vercel", "service") },
    Entry { names: &["Netlify"], cli: Some(("netlify", &["--version"])), ..entry("netlify", "Netlify", "service") },
    Entry { names: &["Firebase"], cli: Some(("firebase", &["--version"])), ..entry("firebase", "Firebase", "service") },
    Entry { names: &["Fly.io"], cli: Some(("fly", &["version"])), ..entry("fly", "Fly.io", "service") },
    Entry { names: &["Supabase"], cli: Some(("supabase", &["--version"])), ..entry("supabase", "Supabase", "service") },
];

/// The catalog entry with this id.
pub fn get(id: &str) -> Option<&'static Entry> {
    CATALOG.iter().find(|e| e.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn has_unique_ids_and_a_way_to_recognise_every_product() {
        let ids: HashSet<_> = CATALOG.iter().map(|e| e.id).collect();
        assert_eq!(ids.len(), CATALOG.len());
        for e in CATALOG {
            assert!(!e.names.is_empty() || !e.exact.is_empty(), "{} has no names", e.id);
            assert!(["app", "tool", "platform", "service"].contains(&e.kind), "{} has kind {}", e.id, e.kind);
            assert!(e.cpe.is_none_or(|c| c.split(':').count() == 2), "{} has a malformed CPE", e.id);
        }
        assert_eq!(get("1password").map(|e| e.name), Some("1Password"));
        assert!(get("nope").is_none());
    }
}
