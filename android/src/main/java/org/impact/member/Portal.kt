package org.impact.member

import java.net.CookieManager
import org.json.JSONTokener
import java.net.HttpURLConnection
import java.net.URI
import org.json.JSONObject

class Portal(val origin: String) {
    companion object { var active: Portal? = null }
    private val cookies = CookieManager()
    class Failure(val status: Int, message: String) : Exception(message)

    private fun request(path: String, body: JSONObject? = null): ByteArray =
        fetch("$origin/api/v1$path", body)

    fun get(path: String): Any = JSONTokener(request(path).decodeToString()).nextValue()
    fun file(path: String, post: Boolean = false) = request(path, if (post) JSONObject() else null)

    fun saveTo(path: String, post: Boolean, output: java.io.OutputStream) {
        fetch("$origin/api/v1$path",if (post) JSONObject() else null,output=output)
    }

    fun uploadPhoto(image: ByteArray, mime: String) {
        val boundary = "Impact" + java.util.UUID.randomUUID()
        val extension = if (mime == "image/png") "png" else "jpg"
        val head = "--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"photo.$extension\"\r\nContent-Type: $mime\r\n\r\n"
        val bytes = head.toByteArray() + image + "\r\n--$boundary--\r\n".toByteArray()
        fetch("$origin/api/v1/persons/me/photo",null,"POST",bytes,"multipart/form-data; boundary=$boundary")
    }
    fun send(path: String, verb: String, data: JSONObject) {
        fetch("$origin/api/v1$path", if (verb == "DELETE") null else data, verb)
    }

    private fun fetch(url: String, body: JSONObject?, verb: String = if (body == null) "GET" else "POST", payload: ByteArray? = null, type: String = "application/json", output: java.io.OutputStream? = null): ByteArray {
        val token = if (verb != "GET") json("/auth/csrf").getString("token") else null
        val uri = URI(url)
        val connection = uri.toURL().openConnection() as HttpURLConnection
        try {
            with(connection) {
                instanceFollowRedirects = false
                useCaches = false
                connectTimeout = 15000
                readTimeout = 60000
                cookies.get(uri, emptyMap()).forEach { (name, values) ->
                    values.forEach { addRequestProperty(name, it) }
                }
                requestMethod = verb
                if (token != null) setRequestProperty("X-CSRF", token)
                if (body != null || payload != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", type)

                    outputStream.use { it.write(payload ?: body.toString().toByteArray()) }
                }
                val status = responseCode
                cookies.put(uri, headerFields)
                if (status !in 200..299) {
                    val error = runCatching {
                        JSONObject(errorStream.bufferedReader().use { it.readText() })
                    }.getOrNull()
                    throw Failure(status, error?.optString("detail")?.ifBlank { error.optString("message") }
                        ?.takeIf { it.isNotBlank() } ?: "Portal error ($status). Check your club address or try again.")
                }
                return inputStream.use { stream ->
                    if (output == null) stream.readBytes() else {
                        stream.copyTo(output)
                        ByteArray(0)
                    }
                }
            }
        } finally {
            connection.disconnect()
        }
    }

    fun json(path: String, body: JSONObject? = null) = JSONObject(request(path, body).decodeToString())

    fun logout() {
        try { request("/auth/logout", JSONObject()) }
        finally { cookies.cookieStore.removeAll() }
    }

    fun card(): ByteArray {
        val path = "/my/id-card/download-latest"
        val pdf = try { request(path) } catch (e: Failure) {
            if (e.status != 409) throw e
            request("/my/id-card/prepare", JSONObject())
            request(path)
        }
        if (!pdf.take(5).toByteArray().decodeToString().equals("%PDF-"))
            throw Failure(0, "The portal did not return a PDF. Please try again.")
        return pdf
    }
}
