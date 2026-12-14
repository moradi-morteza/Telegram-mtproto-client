#include "ConnectionsManager.h"
#include "MTProtoScheme.h"
#include "NativeByteBuffer.h"
#include <algorithm>
#include <mutex>
#include <unordered_map>
#include <iostream>

static std::string hex(const uint8_t *bytes, size_t count) {
    constexpr char digits[] = "0123456789abcdef";
    std::string result(count * 2, '0');
    for (size_t i = 0; i < count; ++i) {
        result[i * 2] = digits[bytes[i] >> 4];
        result[i * 2 + 1] = digits[bytes[i] & 15];
    }
    return result;
}

static std::mutex outputLock;

class Delegate final : public ConnectiosManagerDelegate {
public:
    void onUpdate(int32_t) override {}
    void onSessionCreated(int32_t) override {}
    void onConnectionStateChanged(ConnectionState, int32_t) override {}
    void onUnparsedMessageReceived(int64_t messageId, NativeByteBuffer *buffer, ConnectionType, int32_t) override {
        const auto size = buffer->limit() - buffer->position();
        if (size < 4) return;
        // Limit the event payload independently of the RPC reply stream.
        const auto captured = std::min(size, uint32_t{64 * 1024});
        const auto payload = hex(buffer->bytes() + buffer->position(), captured);
        std::lock_guard<std::mutex> guard(outputLock);
        std::cout << "update " << messageId << ' ' << payload << std::endl;
    }
    void onLogout(int32_t) override {}
    void onUpdateConfig(TL_config *, int32_t) override {}
    void onInternalPushReceived(int32_t) override {}
    void onBytesSent(int32_t, int32_t, int32_t) override {}
    void onBytesReceived(int32_t, int32_t, int32_t) override {}
    void onRequestNewServerIpAndPort(int32_t, int32_t) override {}
    void onProxyError(int32_t) override {}
    void getHostByName(std::string, int32_t, ConnectionSocket *) override {}
    int32_t getInitFlags(int32_t) override { return 0; }
    void onPremiumFloodWait(int32_t, int32_t, bool) override {}
    void onIntegrityCheckClassic(int32_t, int32_t, std::string, std::string) override {}
    void onCaptchaCheck(int32_t, int32_t, std::string, std::string) override {}
};

int main(int argc, char **argv) {
    if (argc != 12) return 2;
    auto &connection = ConnectionsManager::getInstance(0);
    Delegate delegate;
    connection.setDelegate(&delegate);
    connection.init(1, 232, std::stoi(argv[2]), argv[3], argv[4], argv[5], argv[6], argv[6],
                    std::string(argv[1]) + "/", "", "", "", "", "", 0, std::stoll(argv[7]),
                    false, false, false, true, NETWORK_TYPE_WIFI, 0);
    if (*argv[11]) connection.setProxySettings("127.0.0.1", std::stoul(argv[11]), "", "", "");
    if (*argv[8]) connection.applyDatacenterAddress(std::stoul(argv[10]), argv[8], std::stoul(argv[9]));
    {
        std::lock_guard<std::mutex> guard(outputLock);
        std::cout << "ready" << std::endl;
    }
    struct Requests {
        std::mutex lock;
        std::unordered_map<uint64_t, int32_t> tokens;
    };
    auto requests = std::make_shared<Requests>();
    std::string line;
    while (std::getline(std::cin, line)) {
        std::istringstream input(line);
        std::string action;
        uint64_t id;
        if (!(input >> action >> id)) return 2;
        if (action == "user") {
            int64_t user;
            if (!(input >> user)) return 2;
            connection.setUserId(user);
            std::lock_guard<std::mutex> guard(outputLock);
            std::cout << "reply " << id << " ok" << std::endl;
        } else if (action == "cancel") {
            std::lock_guard<std::mutex> guard(requests->lock);
            const auto token = requests->tokens.find(id);
            if (token != requests->tokens.end()) {
                connection.cancelRequest(token->second, false, nullptr);
                requests->tokens.erase(token);
            }
        } else if (action == "rpc") {
            unsigned dc, kind;
            std::string body;
            if (!(input >> dc >> kind >> body) || body.size() % 2 || body.size() < 8) return 2;
            auto request = std::make_unique<TL_api_request>();
            request->request = new NativeByteBuffer(static_cast<uint32_t>(body.size() / 2));
            const auto digit = [](char hex) { return hex <= '9' ? hex - '0' : hex - 'a' + 10; };
            for (size_t i = 0; i < body.size(); i += 2)
                request->request->writeByte(digit(body[i]) * 16 + digit(body[i + 1]));
            request->request->rewind();
            unsigned flags = RequestFlagFailOnServerErrors;
            if (kind == 0) flags |= RequestFlagWithoutLogin | RequestFlagEnableUnauthorized;
            auto type = kind == 2 ? ConnectionTypeDownload : kind == 3 ? ConnectionTypeUpload : ConnectionTypeGeneric;
            std::lock_guard<std::mutex> guard(requests->lock);
            requests->tokens[id] = connection.sendRequest(request.release(),
                [requests, id](TLObject *object, TL_error *error, int32_t, int64_t, int64_t, int32_t) {
                    {
                        std::lock_guard<std::mutex> guard(requests->lock);
                        if (!requests->tokens.erase(id)) return;
                    }
                    std::lock_guard<std::mutex> guard(outputLock);
                    std::cout << "reply " << id << ' ';
                    if (error) {
                        std::cout << "error " << error->code << ' ' <<
                            hex(reinterpret_cast<const uint8_t *>(error->text.data()), error->text.size());
                    } else if (auto *reply = dynamic_cast<TL_api_response *>(object)) {
                        std::cout << "ok " << hex(reply->response->bytes(), reply->response->limit());
                    } else {
                        std::cout << "error 500 556e657870656374656420726573706f6e7365";
                    }
                    std::cout << std::endl;
                }, nullptr, nullptr, flags, dc ? dc : DEFAULT_DATACENTER_ID, type, true);
        } else return 2;
    }
    std::_Exit(0);
}
