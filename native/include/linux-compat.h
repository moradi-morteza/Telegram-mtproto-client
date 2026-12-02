#pragma once
#include <memory>
#include <cstring>
#include <cstdint>
#include <sys/time.h>
#include <openssl/aes.h>
#include <openssl/bn.h>
#include <openssl/modes.h>

using jobject = void *;
inline void AES_ctr128_encrypt(const unsigned char *in, unsigned char *out, size_t size,
                               const AES_KEY *key, unsigned char *iv, unsigned char *buffer, unsigned *index) {
    CRYPTO_ctr128_encrypt(in, out, size, key, iv, buffer, index,
        [](const unsigned char *src, unsigned char *dst, const void *context) {
            AES_encrypt(src, dst, static_cast<const AES_KEY *>(context));
        });
}
inline int BN_primality_test(int *result, const BIGNUM *number, int, BN_CTX *context, int, void *) {
    *result = BN_check_prime(number, context, nullptr);
    return *result >= 0;
}
