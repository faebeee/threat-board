//! Reads when a TLS certificate ends, straight from its DER encoding.

/// The tag, contents and rest of the first DER element.
fn element(der: &[u8]) -> Option<(u8, &[u8], &[u8])> {
    let (&tag, rest) = der.split_first()?;
    let (&first, rest) = rest.split_first()?;
    let (len, rest) = if first < 0x80 {
        (first as usize, rest)
    } else {
        let n = (first & 0x7f) as usize;
        if n == 0 || n > 4 || rest.len() < n {
            return None;
        }
        (rest[..n].iter().fold(0usize, |l, b| (l << 8) | *b as usize), &rest[n..])
    };
    (rest.len() >= len).then(|| (tag, &rest[..len], &rest[len..]))
}

/// When the certificate ends, in seconds since 1970. None when it can't be read.
pub fn expires(der: &[u8]) -> Option<i64> {
    let (_, certificate, _) = element(der)?;
    let (_, mut fields, _) = element(certificate)?;
    // An optional version, then serial number, signature algorithm and issuer come before the validity.
    if fields.first() == Some(&0xa0) {
        fields = element(fields)?.2;
    }
    for _ in 0..3 {
        fields = element(fields)?.2;
    }
    let (_, validity, _) = element(fields)?;
    let (_, _, after) = element(validity)?;
    let (tag, time, _) = element(after)?;
    let time = std::str::from_utf8(time).ok()?;
    // UTCTime has two digits for the year, from 1950 to 2049.
    let full = match tag {
        0x17 if time.get(..2)? < "50" => format!("20{time}"),
        0x17 => format!("19{time}"),
        0x18 => time.to_string(),
        _ => return None,
    };
    chrono::NaiveDateTime::parse_from_str(&full, "%Y%m%d%H%M%SZ").ok().map(|t| t.and_utc().timestamp())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn der(tag: u8, body: &[u8]) -> Vec<u8> {
        let mut out = vec![tag];
        if body.len() < 0x80 {
            out.push(body.len() as u8)
        } else {
            out.extend([0x82, (body.len() >> 8) as u8, body.len() as u8])
        }
        out.extend(body);
        out
    }

    fn certificate(tag: u8, end: &str, version: bool) -> Vec<u8> {
        let validity = der(0x30, &[der(0x17, b"250101000000Z"), der(tag, end.as_bytes())].concat());
        let mut fields = if version { der(0xa0, &der(2, &[2])) } else { vec![] };
        fields.extend([der(2, &[1]), der(0x30, &[]), der(0x30, &[0; 200]), validity].concat());
        der(0x30, &der(0x30, &fields))
    }

    #[test]
    fn reads_both_kinds_of_time() {
        assert_eq!(expires(&certificate(0x17, "270101000000Z", true)), Some(1_798_761_600));
        assert_eq!(expires(&certificate(0x18, "20500101000000Z", false)), Some(2_524_608_000));
    }

    #[test]
    fn refuses_anything_else() {
        assert_eq!(expires(b""), None);
        assert_eq!(expires(&[0x30, 0x84, 0xff]), None);
        assert_eq!(expires(&certificate(0x04, "270101000000Z", true)), None);
    }
}
