//! Unsafe settings in Terraform: public storage, ports open to the internet, policies that allow everything,
//! secrets written out. It reads the blocks and attributes of `.tf` files; it does not resolve variables or modules.
use super::{Found, is_literal_secret, is_sensitive, names_secret};
use regex::Regex;
use std::sync::LazyLock;

/// A block such as `resource "aws_s3_bucket" "logs" { … }`.
#[derive(Debug, Default)]
struct Block {
    kind: String,
    labels: Vec<String>,
    line: usize,
    /// (name, the expression as written, line)
    attrs: Vec<(String, String, usize)>,
    blocks: Vec<Block>,
}

impl Block {
    fn attr(&self, name: &str) -> Option<&(String, String, usize)> {
        self.attrs.iter().find(|a| a.0 == name)
    }

    /// The expression of an attribute, without quotes; empty when it is not set.
    fn get(&self, name: &str) -> &str {
        self.attr(name).map_or("", |a| a.1.trim_matches('"'))
    }

    fn children<'a>(&'a self, kind: &'a str) -> impl Iterator<Item = &'a Block> {
        self.blocks.iter().filter(move |b| b.kind == kind)
    }
}

/// Reads the blocks of a file. It is forgiving: what it can't make sense of is skipped.
struct Parser<'a> {
    text: &'a str,
    at: usize,
}

impl Parser<'_> {
    fn rest(&self) -> &str {
        &self.text[self.at..]
    }

    fn line(&self) -> usize {
        self.text[..self.at].bytes().filter(|b| *b == b'\n').count() + 1
    }

    /// Skips white space and comments.
    fn space(&mut self) {
        loop {
            let r = self.rest();
            let skip = if r.starts_with('#') || r.starts_with("//") {
                r.find('\n').unwrap_or(r.len())
            } else if r.starts_with("/*") {
                r.find("*/").map_or(r.len(), |i| i + 2)
            } else {
                r.len() - r.trim_start().len()
            };
            if skip == 0 {
                return;
            }
            self.at += skip;
        }
    }

    /// The end of a quoted string that starts at `from`, `${"…"}` inside it included.
    fn string_end(&self, from: usize) -> usize {
        let b = self.text.as_bytes();
        let (mut i, mut depth) = (from + 1, 0);
        while i < b.len() {
            match b[i] {
                b'\\' => i += 1,
                b'$' if b.get(i + 1) == Some(&b'{') => {
                    depth += 1;
                    i += 1;
                }
                b'}' if depth > 0 => depth -= 1,
                b'"' if depth == 0 => return i + 1,
                // A string of its own inside `${…}`.
                b'"' => {
                    i = self.string_end(i);
                    continue;
                }
                _ => {}
            }
            i += 1;
        }
        b.len()
    }

    /// An expression: up to the end of its line, over brackets, strings and heredocs.
    fn expression(&mut self) -> String {
        let start = self.at;
        let b = self.text.as_bytes();
        let mut depth = 0usize;
        while self.at < b.len() {
            match b[self.at] {
                b'"' => {
                    self.at = self.string_end(self.at);
                    continue;
                }
                b'<' if self.rest().starts_with("<<") => {
                    let head = self.rest().lines().next().unwrap_or_default();
                    let word = head.trim_start_matches(['<', '-']).trim().to_string();
                    let mut end = self.at;
                    for l in self.rest().split_inclusive('\n') {
                        end += l.len();
                        if l.trim() == word {
                            break;
                        }
                    }
                    self.at = end;
                    if depth == 0 {
                        break;
                    }
                    continue;
                }
                b'#' => {
                    if depth == 0 {
                        break;
                    }
                    self.at += self.rest().find('\n').unwrap_or(self.rest().len());
                    continue;
                }
                b'/' if self.rest().starts_with("//") => {
                    if depth == 0 {
                        break;
                    }
                    self.at += self.rest().find('\n').unwrap_or(self.rest().len());
                    continue;
                }
                b'/' if self.rest().starts_with("/*") => {
                    self.at += self.rest().find("*/").map_or(self.rest().len(), |i| i + 2);
                    continue;
                }
                b'{' | b'[' | b'(' => depth += 1,
                b'}' | b']' | b')' if depth == 0 => break,
                b'}' | b']' | b')' => depth -= 1,
                b'\n' if depth == 0 => break,
                _ => {}
            }
            self.at += 1;
        }
        self.text[start..self.at].trim().to_string()
    }

    /// The attributes and blocks up to the closing brace, or the end of the file.
    fn body(&mut self, into: &mut Block) {
        static WORD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"^(?:[\w-]+|"[^"\n]*")"#).unwrap());
        loop {
            self.space();
            if self.rest().is_empty() {
                return;
            }
            if self.rest().starts_with('}') {
                self.at += 1;
                return;
            }
            let line = self.line();
            let mut words: Vec<String> = vec![];
            while let Some(m) = WORD.find(self.rest()).map(|m| m.as_str().to_string()) {
                self.at += m.len();
                words.push(m.trim_matches('"').to_string());
                self.at += self.rest().len() - self.rest().trim_start_matches([' ', '\t']).len();
            }
            let next = self.rest().chars().next();
            if next == Some('=') && words.len() == 1 {
                self.at += 1;
                let value = self.expression();
                into.attrs.push((words.remove(0), value, line));
            } else if next == Some('{') && !words.is_empty() {
                self.at += 1;
                let mut b = Block { kind: words.remove(0), labels: words, line, ..Default::default() };
                self.body(&mut b);
                into.blocks.push(b);
            } else {
                self.at += next.map_or(0, char::len_utf8);
            }
        }
    }
}

fn parse(text: &str) -> Block {
    let mut root = Block::default();
    let mut p = Parser { text, at: 0 };
    // A stray closing brace ends the body early; go on behind it.
    while p.at < text.len() {
        p.body(&mut root);
    }
    root
}

fn is_everywhere(sources: &str) -> bool {
    ["0.0.0.0/0", "::/0"].iter().any(|s| sources.contains(s)) || matches!(sources, "*" | "Internet" | "Any")
}

/// Records a port range that every address can reach: web ports are an entry, others are findings.
fn open_range(name: &str, from: &str, to: &str, protocol: &str, line: usize, out: &mut Found) {
    let all = protocol == "-1" || protocol == "all" || from == "*";
    // Ports set through a variable are not known.
    let (Ok(a), Ok(b)) = (from.parse::<i64>(), to.parse::<i64>()) else {
        if all {
            out.issue("tf-open-admin", format!("{name} (every port)"), line);
        }
        return;
    };
    let ports = if a == b { a.to_string() } else { format!("{a}–{b}") };
    if all || (a <= 0 && b >= 65535) || (a == 0 && b == 0) {
        out.issue("tf-open-admin", format!("{name} (every port)"), line);
    } else if (a..=b.min(a + 65535)).any(|p| u16::try_from(p).is_ok_and(is_sensitive)) {
        out.issue("tf-open-admin", format!("{name} ({ports})"), line);
    } else if a == b && matches!(a, 80 | 443) {
        out.entry("web-port", format!("{name} ({ports})"), line);
    } else {
        out.issue("tf-open-port", format!("{name} ({ports})"), line);
    }
}

/// "80", "8000-9000" or "*" as a range.
fn range(ports: &str) -> (&str, &str) {
    ports.split_once('-').unwrap_or((ports, ports))
}

/// Whether one statement of an inline policy (JSON or `jsonencode`) allows every action on every resource.
fn allows_everything(policy: &str) -> bool {
    static ACTION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""?Action"?\s*[=:]\s*\[?\s*"(?:\*|\*:\*)""#).unwrap());
    static RESOURCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""?Resource"?\s*[=:]\s*\[?\s*"\*""#).unwrap());
    static DENY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""?Effect"?\s*[=:]\s*"Deny""#).unwrap());
    policy.split('{').any(|s| ACTION.is_match(s) && RESOURCE.is_match(s) && !DENY.is_match(s))
}

fn secrets(name: &str, b: &Block, out: &mut Found) {
    for (attr, value, line) in &b.attrs {
        if names_secret(attr) && value.starts_with('"') && is_literal_secret(value) {
            out.issue("tf-secret", format!("{name}.{attr}"), *line);
        }
    }
    for c in &b.blocks {
        secrets(name, c, out);
    }
}

fn resource(b: &Block, out: &mut Found) {
    let kind = b.labels.first().map_or("", String::as_str);
    let name = b.labels.join(".");
    let line_of = |attr: &str| b.attr(attr).map_or(b.line, |a| a.2);
    match kind {
        "aws_s3_bucket" | "aws_s3_bucket_acl" if b.get("acl").starts_with("public-") => out.issue("tf-public-bucket", name.clone(), line_of("acl")),
        "aws_s3_bucket_public_access_block" => {
            let off = ["block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets"].into_iter().find(|a| b.get(a) == "false");
            if let Some(a) = off {
                out.issue("tf-public-block", name.clone(), line_of(a));
            }
        }
        "azurerm_storage_account" if b.get("allow_nested_items_to_be_public") == "true" => {
            out.issue("tf-public-bucket", name.clone(), line_of("allow_nested_items_to_be_public"));
        }
        "azurerm_storage_container" if matches!(b.get("container_access_type"), "blob" | "container") => {
            out.issue("tf-public-bucket", name.clone(), line_of("container_access_type"));
        }
        k if k.starts_with("google_storage_bucket") => {
            let who = format!("{}{}{}", b.get("member"), b.get("members"), b.get("entity"));
            if who.contains("allUsers") || who.contains("allAuthenticatedUsers") {
                out.issue("tf-public-bucket", name.clone(), b.line);
            }
        }
        k if k.starts_with("google_cloud_run") && format!("{}{}", b.get("member"), b.get("members")).contains("allUsers") => {
            out.entry("cloud-run", name.clone(), b.line)
        }
        "aws_security_group" | "aws_default_security_group" => {
            for r in b.children("ingress").filter(|r| is_everywhere(&format!("{}{}", r.get("cidr_blocks"), r.get("ipv6_cidr_blocks")))) {
                open_range(&name, r.get("from_port"), r.get("to_port"), r.get("protocol"), r.line, out);
            }
        }
        "aws_security_group_rule" if b.get("type") == "ingress" && is_everywhere(&format!("{}{}", b.get("cidr_blocks"), b.get("ipv6_cidr_blocks"))) => {
            open_range(&name, b.get("from_port"), b.get("to_port"), b.get("protocol"), b.line, out);
        }
        "aws_vpc_security_group_ingress_rule" if is_everywhere(&format!("{}{}", b.get("cidr_ipv4"), b.get("cidr_ipv6"))) => {
            open_range(&name, b.get("from_port"), b.get("to_port"), b.get("ip_protocol"), b.line, out);
        }
        "google_compute_firewall" if b.get("direction") != "EGRESS" && is_everywhere(b.get("source_ranges")) => {
            for a in b.children("allow") {
                let ports: Vec<&str> = a.get("ports").split(['[', ']', ',', '"', ' ', '\n']).filter(|p| !p.is_empty()).collect();
                if ports.is_empty() && a.get("protocol") != "icmp" {
                    open_range(&name, "*", "*", "all", a.line, out);
                }
                for (from, to) in ports.into_iter().map(range) {
                    open_range(&name, from, to, "tcp", a.line, out);
                }
            }
        }
        "azurerm_network_security_rule" => azure_rule(&name, b, out),
        "azurerm_network_security_group" => {
            for r in b.children("security_rule") {
                azure_rule(&name, r, out);
            }
        }
        "aws_db_instance" | "aws_rds_cluster_instance" | "aws_redshift_cluster" => {
            if b.get("publicly_accessible") == "true" {
                out.issue("tf-public-db", name.clone(), line_of("publicly_accessible"));
            }
            // A replica or a restored database takes the setting from its source.
            let own = b.attr("replicate_source_db").is_none() && b.attr("snapshot_identifier").is_none();
            if kind == "aws_db_instance" && own && matches!(b.get("storage_encrypted"), "" | "false") {
                out.issue("tf-unencrypted", name.clone(), line_of("storage_encrypted"));
            }
        }
        "google_sql_database_instance" => {
            let networks = b.children("settings").flat_map(|s| s.children("ip_configuration")).flat_map(|c| c.children("authorized_networks"));
            if let Some(n) = networks.into_iter().find(|n| is_everywhere(n.get("value"))) {
                out.issue("tf-public-db", name.clone(), n.line);
            }
        }
        "aws_lambda_function_url" if b.get("authorization_type") == "NONE" => {
            out.issue("tf-open-function", name.clone(), line_of("authorization_type"));
            out.entry("function-url", name.clone(), b.line);
        }
        "aws_lb" | "aws_alb" if b.get("internal") != "true" => out.entry("load-balancer", name.clone(), b.line),
        "aws_api_gateway_rest_api" | "aws_apigatewayv2_api" | "aws_cloudfront_distribution" => out.entry("web-front", name.clone(), b.line),
        k if k.starts_with("aws_iam_") => {
            let policy = b.attrs.iter().find(|a| matches!(a.0.as_str(), "policy" | "inline_policy") && allows_everything(&a.1));
            if let Some(a) = policy {
                out.issue("tf-wildcard-iam", name.clone(), a.2);
            } else if b.get("policy_arn").ends_with("/AdministratorAccess") {
                out.issue("tf-wildcard-iam", name.clone(), line_of("policy_arn"));
            }
        }
        _ => {}
    }
    secrets(&name, b, out);
}

fn azure_rule(name: &str, r: &Block, out: &mut Found) {
    let inbound = r.get("direction").eq_ignore_ascii_case("inbound") && r.get("access").eq_ignore_ascii_case("allow");
    if inbound && is_everywhere(r.get("source_address_prefix")) {
        let (from, to) = range(r.get("destination_port_range"));
        open_range(name, from, to, "tcp", r.line, out);
    }
}

/// Looks through one Terraform file.
pub fn find(text: &str, out: &mut Found) {
    for b in &parse(text).blocks {
        let name = b.labels.join(".");
        match b.kind.as_str() {
            "resource" => resource(b, out),
            "data" if name.starts_with("aws_iam_policy_document") => {
                let all = |s: &Block, a: &str| s.get(a).split(['[', ']', ',', '\n', ' ']).any(|v| v == "\"*\"");
                if let Some(s) = b.children("statement").find(|s| s.get("effect") != "Deny" && all(s, "actions") && all(s, "resources")) {
                    out.issue("tf-wildcard-iam", name, s.line);
                }
            }
            "variable" if b.labels.first().is_some_and(|l| names_secret(l)) => {
                if let Some(d) = b.attr("default").filter(|d| d.1.starts_with('"') && is_literal_secret(&d.1)) {
                    out.issue("tf-secret", format!("var.{name}"), d.2);
                }
            }
            "provider" | "module" => secrets(&format!("{}.{name}", b.kind), b, out),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::run;
    use super::*;

    fn short(text: &str) -> Vec<(&'static str, String)> {
        run(find, text).0.into_iter().map(|i| (i.0, i.1)).collect()
    }

    #[test]
    fn reads_blocks_strings_comments_and_heredocs() {
        let b = parse(
            "# c {\nresource \"a\" \"b\" {\n  x = \"${var.y[\"}\"]}\" // }\n  l = [\n    \"1\", # ]\n  ]\n  p = <<-EOT\n    { } }\n  EOT\n  n { m = 1 }\n}\n}\nlocals { z = true }\n",
        );
        assert_eq!(b.blocks.iter().map(|b| b.kind.as_str()).collect::<Vec<_>>(), ["resource", "locals"]);
        let r = &b.blocks[0];
        assert_eq!((r.line, r.attrs.len(), r.blocks.len(), r.blocks[0].get("m")), (2, 3, 1, "1"));
        assert_eq!(b.blocks[1].get("z"), "true");
    }

    #[test]
    fn tells_open_ports_apart() {
        let sg = |from: i32, to: i32, cidr: &str| {
            format!(
                "resource \"aws_security_group\" \"w\" {{\n  ingress {{\n    from_port = {from}\n    to_port = {to}\n    protocol = \"tcp\"\n    cidr_blocks = [\"{cidr}\"]\n  }}\n}}\n"
            )
        };
        assert_eq!(run(find, &sg(22, 22, "0.0.0.0/0")).0, [("tf-open-admin", "aws_security_group.w (22)".to_string(), 2)]);
        assert_eq!(short(&sg(8000, 8100, "0.0.0.0/0"))[0], ("tf-open-admin", "aws_security_group.w (8000–8100)".to_string()));
        assert_eq!(short(&sg(4000, 4000, "0.0.0.0/0"))[0].0, "tf-open-port");
        assert_eq!(short(&sg(0, 65535, "0.0.0.0/0"))[0].1, "aws_security_group.w (every port)");
        assert!(short(&sg(22, 22, "10.0.0.0/8")).is_empty());
        let web = run(find, &sg(443, 443, "0.0.0.0/0"));
        assert_eq!((web.0.len(), web.1), (0, vec![("web-port", "aws_security_group.w (443)".to_string())]));
        let google = "resource \"google_compute_firewall\" \"f\" {\n  source_ranges = [\"0.0.0.0/0\"]\n  allow {\n    protocol = \"tcp\"\n    ports = [\"443\", \"3389\"]\n  }\n}";
        assert_eq!(short(google), [("tf-open-admin", "google_compute_firewall.f (3389)".to_string())]);
        let azure = "resource \"azurerm_network_security_rule\" \"r\" {\n  direction = \"Inbound\"\n  access = \"Allow\"\n  source_address_prefix = \"*\"\n  destination_port_range = \"*\"\n}";
        assert_eq!(short(azure), [("tf-open-admin", "azurerm_network_security_rule.r (every port)".to_string())]);
    }

    #[test]
    fn finds_public_data_and_wide_policies() {
        let text = r#"
resource "aws_s3_bucket_acl" "a" { acl = "public-read" }
resource "aws_s3_bucket_public_access_block" "b" { block_public_acls = false }
resource "google_storage_bucket_iam_member" "c" { member = "allUsers" }
resource "aws_db_instance" "d" {
  publicly_accessible = true
  storage_encrypted   = true
  password            = "k3Jd93kfLsQ"
}
resource "aws_db_instance" "e" { password = var.db_password }
resource "aws_iam_policy" "f" {
  policy = jsonencode({ Statement = [{ Effect = "Allow", Action = "*", Resource = "*" }] })
}
resource "aws_iam_policy" "g" {
  policy = jsonencode({ Statement = [{ Effect = "Allow", Action = "s3:*", Resource = "*" }, { Effect = "Deny", Action = "*", Resource = "*" }] })
}
data "aws_iam_policy_document" "h" {
  statement {
    actions   = ["*"]
    resources = ["*"]
  }
}
resource "aws_lambda_function_url" "i" { authorization_type = "NONE" }
variable "api_token" { default = "k3Jd93kfLsQ" }
"#;
        let want = [
            ("tf-public-bucket", "aws_s3_bucket_acl.a"),
            ("tf-public-block", "aws_s3_bucket_public_access_block.b"),
            ("tf-public-bucket", "google_storage_bucket_iam_member.c"),
            ("tf-public-db", "aws_db_instance.d"),
            ("tf-secret", "aws_db_instance.d.password"),
            ("tf-unencrypted", "aws_db_instance.e"),
            ("tf-wildcard-iam", "aws_iam_policy.f"),
            ("tf-wildcard-iam", "aws_iam_policy_document.h"),
            ("tf-open-function", "aws_lambda_function_url.i"),
            ("tf-secret", "var.api_token"),
        ];
        assert_eq!(short(text), want.map(|(a, b)| (a, b.to_string())));
    }

    #[test]
    fn survives_files_it_cannot_make_sense_of() {
        for t in ["", "}", "{", "resource \"a", "x = <<EOT\nnever closed", "é = {", "a b c", "= = ="] {
            assert!(short(t).is_empty(), "{t}");
        }
    }
}
