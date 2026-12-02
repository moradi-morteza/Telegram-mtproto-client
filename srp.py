"""Telegram's SRP password proof, based on Telegram Web K's srp.ts."""
import base64
import hashlib
import secrets
from pathlib import Path

PRIME = bytes.fromhex((Path(__file__).parent / "native/schema/dh-prime.hex").read_text())
ALGORITHM = "passwordKdfAlgoSHA256SHA256PBKDF2HMACSHA512iter100000SHA256ModPow"

def digest(*values):
    return hashlib.sha256(b"".join(values)).digest()

def as_int(value):
    return int.from_bytes(value, "big")

def padded(value):
    return value.to_bytes(256, "big")

def password_proof(password, state):
    algo = state["current_algo"]
    if algo["_"] != ALGORITHM or base64.b64decode(algo["p"]) != PRIME:
        raise ValueError("Unsupported Telegram password parameters")
    p, g = as_int(PRIME), algo["g"]
    generators = {2: p % 8 == 7, 3: p % 3 == 2, 4: True,
                  5: p % 5 in (1, 4), 6: p % 24 in (19, 23), 7: p % 7 in (3, 5, 6)}
    if not generators.get(g):
        raise ValueError("Invalid Telegram SRP generator")
    salt1, salt2 = (base64.b64decode(algo[key]) for key in ("salt1", "salt2"))
    remote = base64.b64decode(state["srp_B"])
    b = as_int(remote)
    if not (248 <= len(remote) <= 256 and 0 < b < p):
        raise ValueError("Invalid Telegram SRP challenge")
    first = digest(salt1, password.encode(), salt1)
    second = digest(salt2, first, salt2)
    x = as_int(digest(salt2, hashlib.pbkdf2_hmac("sha512", second, salt1, 100000), salt2))
    multiplier = as_int(digest(PRIME, padded(g)))
    verifier = pow(g, x, p)
    base = (b - multiplier * verifier) % p
    if base in (0, 1, p - 1):
        raise ValueError("Invalid Telegram SRP value")
    secret = secrets.randbits(2048)
    public = padded(pow(g, secret, p))
    scrambling = as_int(digest(public, padded(b)))
    if not scrambling:
        raise ValueError("Invalid Telegram SRP proof")
    shared = digest(padded(pow(base, secret + scrambling * x, p)))
    mix = bytes(left ^ right for left, right in zip(digest(PRIME), digest(padded(g))))
    return {"_": "inputCheckPasswordSRP", "srp_id": state["srp_id"], "A": public,
            "M1": digest(mix, digest(salt1), digest(salt2), public, padded(b), shared)}
