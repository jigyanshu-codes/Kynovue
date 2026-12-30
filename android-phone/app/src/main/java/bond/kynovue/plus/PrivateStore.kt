package bond.kynovue.plus

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class PrivateStore(context: Context, owner:String="") {
    private val prefs = context.getSharedPreferences("private_v1"+owner.filter {it.isLetterOrDigit()}, Context.MODE_PRIVATE)
    private companion object {
        const val alias = "kynovue.phone.v1"
        val key: SecretKey by lazy {
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            store.getKey(alias, null) as? SecretKey ?: KeyGenerator.getInstance("AES","AndroidKeyStore").run {
                init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setKeySize(256)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
                generateKey()
            }
        }
    }
    fun getString(name: String, fallback: String?): String? {
        val encoded = prefs.getString(name,null) ?: return fallback
        return runCatching {
            val bytes = Base64.decode(encoded,Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,bytes,0,12))
            cipher.updateAAD(name.toByteArray())
            String(cipher.doFinal(bytes,12,bytes.size-12),Charsets.UTF_8)
        }.getOrDefault(fallback)
    }
    fun putString(name: String,value: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key)
        cipher.updateAAD(name.toByteArray())
        val encoded = Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray()),Base64.NO_WRAP)
        prefs.edit().putString(name,encoded).apply()
    }
    fun remove(name: String) = prefs.edit().remove(name).apply()
}
