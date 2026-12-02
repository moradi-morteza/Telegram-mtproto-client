"""Encode and decode the Telegram Desktop TL schema."""
import base64
import re
import struct
from pathlib import Path

class Schema:
    def __init__(self):
        self.methods = {}
        self.objects = {}
        self.constructors = {}
        for file in ("mtproto.tl", "api.tl"):
            functions = False
            for line in (Path(__file__).parent / "native/schema" / file).read_text().splitlines():
                line = line.split("//", 1)[0].strip()
                if line in ("---functions---", "---types---"):
                    functions = line == "---functions---"
                match = re.fullmatch(r"([\w.]+)#([\da-f]+) (.*?)= (.+);", line)
                if match is None:
                    continue
                name, code, params, result = match.groups()
                fields = [tuple(field.split(":", 1)) for field in params.split() if ":" in field and "{" not in field]
                definition = (name, int(code, 16), fields, result)
                if functions:
                    self.methods[name] = definition
                else:
                    self.objects[name] = definition
                    self.constructors[int(code, 16)] = definition

    def request(self, method, params):
        if method not in self.methods:
            raise ValueError(f"Unknown Telegram method {method}")
        definition = self.methods[method]
        return self.encode(definition, params), definition[3]

    def encode(self, definition, values):
        name, code, fields, _ = definition
        options = {}
        for key, field_type in fields:
            if "?" in field_type and key in values and values[key] is not None:
                flag, item_type = field_type.split("?")
                if item_type == "true" and not values[key]:
                    continue
                register, bit = flag.split(".")
                options[register] = options.get(register, 0) | 1 << int(bit)
        chunks = [struct.pack("<I", code)]
        for key, field_type in fields:
            if field_type == "#":
                chunks.append(struct.pack("<I", options.get(key, 0)))
                continue
            if "?" in field_type:
                flag, field_type = field_type.split("?")
                register, bit = flag.split(".")
                if not (options.get(register, 0) & 1 << int(bit)):
                    continue
            if key not in values:
                raise ValueError(f"{name}.{key} is required")
            chunks.append(self.encode_type(field_type, values[key]))
        return b"".join(chunks)

    def encode_type(self, field_type, value):
        if field_type in ("int", "long", "double"):
            return struct.pack({"int": "<i", "long": "<q", "double": "<d"}[field_type],
                               float(value) if field_type == "double" else int(value))
        if field_type == "true":
            return b""
        if field_type == "Bool":
            return struct.pack("<I", 0x997275b5 if value else 0xbc799737)
        if field_type in ("bytes", "string"):
            if field_type == "bytes":
                value = value if isinstance(value, bytes) else base64.b64decode(value, validate=True)
            else:
                value = value.encode()
            size = len(value)
            prefix = bytes([size]) if size < 254 else b"\xfe" + size.to_bytes(3, "little")
            return prefix + value + bytes(-(size + len(prefix)) % 4)
        vector = re.fullmatch(r"(vector|Vector)<(.+)>", field_type)
        if vector:
            prefix = struct.pack("<I", 0x1cb5c415) if vector[1] == "Vector" else b""
            return prefix + struct.pack("<I", len(value)) + b"".join(self.encode_type(vector[2], item) for item in value)
        if field_type.startswith("!"):
            return self.request(value["method"], value.get("params", {}))[0]
        if field_type in ("int128", "int256"):
            decoded = base64.b64decode(value, validate=True)
            if len(decoded) != int(field_type[3:]) // 8:
                raise ValueError(f"Invalid {field_type} size")
            return decoded
        constructor = self.objects.get(value.get("_"))
        if constructor is None or constructor[3] != field_type:
            raise ValueError(f"Expected a {field_type} constructor")
        return self.encode(constructor, value)

    def decode(self, data, field_type):
        reader = Reader(self, data)
        result = reader.read(field_type)
        if reader.offset != len(data):
            raise ValueError("Trailing bytes in Telegram response")
        return result

class Reader:
    def __init__(self, schema, data):
        self.schema = schema
        self.data = data
        self.offset = 0

    def take(self, count):
        end = self.offset + count
        if end > len(self.data):
            raise ValueError("Truncated Telegram response")
        result = self.data[self.offset:end]
        self.offset = end
        return result

    def number(self, kind):
        return struct.unpack(kind, self.take(struct.calcsize(kind)))[0]

    def read(self, field_type):
        if field_type in ("#", "int", "long", "double"):
            value = self.number({"#": "<I", "int": "<i", "long": "<q", "double": "<d"}[field_type])
            return str(value) if field_type == "long" else value
        if field_type == "true":
            return True
        if field_type in ("int128", "int256"):
            return base64.b64encode(self.take(int(field_type[3:]) // 8)).decode()
        if field_type in ("bytes", "string"):
            start = self.offset
            size = self.take(1)[0]
            if size == 254:
                size = int.from_bytes(self.take(3), "little")
            value = self.take(size)
            self.take(-(self.offset - start) % 4)
            return value.decode(errors="replace") if field_type == "string" else base64.b64encode(value).decode()
        vector = re.fullmatch(r"(vector|Vector)<(.+)>", field_type)
        if vector:
            if vector[1] == "Vector" and self.number("<I") != 0x1cb5c415:
                raise ValueError("Invalid Telegram vector")
            count = self.number("<I")
            if count > 1_000_000:
                raise ValueError("Invalid Telegram vector length")
            return [self.read(vector[2]) for _ in range(count)]
        code = self.number("<I")
        if field_type == "Bool" and code in (0x997275b5, 0xbc799737):
            return code == 0x997275b5
        definition = self.schema.constructors.get(code)
        if definition is None:
            raise ValueError(f"Unknown Telegram constructor {code:08x}")
        name, _, fields, _ = definition
        result = {"_": name}
        for key, item_type in fields:
            if "?" in item_type:
                flag, item_type = item_type.split("?")
                register, bit = flag.split(".")
                if not (result[register] & 1 << int(bit)):
                    continue
            result[key] = self.read(item_type)
        return result
