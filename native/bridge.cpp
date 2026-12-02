#include "ConnectionsManager.h"
#include "MTProtoScheme.h"
#include "NativeByteBuffer.h"
#include <chrono>
#include <future>
#include <iomanip>
#include <iostream>

static std::string hex(const uint8_t *bytes, size_t count) {
    std::ostringstream result;
    result << std::hex << std::setfill('0');
    for (size_t i = 0; i < count; ++i) result << std::setw(2) << unsigned(bytes[i]);
    return result.str();
}

class Delegate final : public ConnectiosManagerDelegate {
public:
    void onUpdate(int32_t) override {}
    void onSessionCreated(int32_t) override {}
    void onConnectionStateChanged(ConnectionState, int32_t) override {}
    void onUnparsedMessageReceived(int64_t, NativeByteBuffer *, ConnectionType, int32_t) override {}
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
    if (argc != 11) return 2;
    auto &connection = ConnectionsManager::getInstance(0);
    Delegate delegate;
    connection.setDelegate(&delegate);
    connection.init(1, 232, std::stoi(argv[2]), argv[3], argv[4], argv[5], argv[6], argv[6],
                    std::string(argv[1]) + "/", "", "", "", "", "", 0, std::stoll(argv[7]),
                    false, false, false, true, NETWORK_TYPE_WIFI, 0);
    if (*argv[8]) connection.applyDatacenterAddress(std::stoul(argv[10]), argv[8], std::stoul(argv[9]));
    std::cout << "ready" << std::endl;
    std::string line;
    while (std::getline(std::cin, line)) {
        std::istringstream input(line);
        std::string action;
        input >> action;
        if (action == "user") {
            int64_t user;
            input >> user;
            connection.setUserId(user);
            std::cout << "ok" << std::endl;
        } else if (action == "rpc") {
            unsigned dc, kind;
            std::string body;
            if (!(input >> dc >> kind >> body) || body.size() % 2 || body.size() < 8) return 2;
            auto request = std::make_unique<TL_api_request>();
            request->request = new NativeByteBuffer(static_cast<uint32_t>(body.size() / 2));
            for (size_t i = 0; i < body.size(); i += 2)
                request->request->writeByte(std::stoul(body.substr(i, 2), nullptr, 16));
            request->request->rewind();
            auto result = std::make_shared<std::promise<std::string>>();
            auto future = result->get_future();
            unsigned flags = RequestFlagFailOnServerErrors;
            if (kind == 0) flags |= RequestFlagWithoutLogin | RequestFlagEnableUnauthorized;
            auto type = kind == 2 ? ConnectionTypeDownload : kind == 3 ? ConnectionTypeUpload : ConnectionTypeGeneric;
            auto token = connection.sendRequest(request.release(),
                [result](TLObject *object, TL_error *error, int32_t, int64_t, int64_t, int32_t) {
                    if (error) {
                        result->set_value("error " + std::to_string(error->code) + " " +
                            hex(reinterpret_cast<const uint8_t *>(error->text.data()), error->text.size()));
                    } else if (auto *reply = dynamic_cast<TL_api_response *>(object)) {
                        result->set_value("ok " + hex(reply->response->bytes(), reply->response->limit()));
                    } else {
                        result->set_value("error 500 556e657870656374656420726573706f6e7365");
                    }
                }, nullptr, nullptr, flags, dc ? dc : DEFAULT_DATACENTER_ID, type, true);
            if (future.wait_for(std::chrono::seconds(15)) == std::future_status::ready) {
                std::cout << future.get() << std::endl;
            } else {
                connection.cancelRequest(token, false, nullptr);
                std::cout << "error 504 54656c656772616d20726571756573742074696d6564206f7574" << std::endl;
            }
        } else return 2;
    }
    std::cout.flush();
    std::_Exit(0);
}
