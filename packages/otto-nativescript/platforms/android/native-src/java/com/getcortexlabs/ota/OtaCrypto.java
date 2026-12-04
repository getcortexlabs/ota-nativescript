package com.getcortexlabs.ota;

import android.util.Base64;

import com.google.crypto.tink.subtle.Ed25519Verify;

import java.io.FileInputStream;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;

public final class OtaCrypto {
    private static final char[] HEX = "0123456789abcdef".toCharArray();

    private OtaCrypto() {
    }

    public static boolean verifyEd25519(
            String publicKeyBase64,
            String signatureBase64,
            String messageBase64
    ) {
        if (publicKeyBase64 == null || signatureBase64 == null || messageBase64 == null) {
            return false;
        }
        try {
            byte[] publicKey = Base64.decode(publicKeyBase64, Base64.DEFAULT);
            byte[] signature = Base64.decode(signatureBase64, Base64.DEFAULT);
            byte[] message = Base64.decode(messageBase64, Base64.DEFAULT);
            if (publicKey.length != 32 || signature.length != 64) {
                return false;
            }
            Ed25519Verify verifier = new Ed25519Verify(publicKey);
            verifier.verify(signature, message);
            return true;
        } catch (IllegalArgumentException | GeneralSecurityException e) {
            return false;
        }
    }

    public static String sha256File(String filePath) {
        if (filePath == null || filePath.isEmpty()) {
            return "";
        }
        try (FileInputStream fis = new FileInputStream(filePath)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[65536];
            int n;
            while ((n = fis.read(buffer)) != -1) {
                md.update(buffer, 0, n);
            }
            byte[] digest = md.digest();
            char[] out = new char[digest.length * 2];
            for (int i = 0; i < digest.length; i++) {
                int v = digest[i] & 0xff;
                out[i * 2] = HEX[v >>> 4];
                out[i * 2 + 1] = HEX[v & 0x0f];
            }
            return new String(out);
        } catch (IOException | GeneralSecurityException e) {
            return "";
        }
    }
}
