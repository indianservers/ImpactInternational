package org.impact.member

import org.json.*
import android.widget.EditText

fun EditText.value() = text.toString().trim()
fun MemberActivity.form(source: JSONObject, fields: String, flags: String = "", lists: String = ""): () -> JSONObject {
    val inputs = fields.split(" ").filter { it.isNotEmpty() }.associateWith { field(caption(it),source.str(it)) }
    val options = flags.split(" ").filter { it.isNotEmpty() }.associateWith { check(caption(it),source.optBoolean(it)) }
    val tags = lists.split(" ").filter { it.isNotEmpty() }.associateWith {
        field(caption(it) + " (comma separated)", source.optJSONArray(it)?.join(", ")?.replace("\"","").orEmpty())
    }
    return {
        JSONObject(source.toString()).apply {
            inputs.forEach { (k,v) -> put(k,v.value()) }
            options.forEach { (k,v) -> put(k,v.isChecked) }
            tags.forEach { (k,v) -> put(k,JSONArray(v.value().split(",").map { it.trim() }.filter { it.isNotEmpty() })) }
        }
    }
}

fun MemberActivity.feature(route: String) {
    when (route) {
        "my-membership" -> membership()
        "profile" -> account()
        "apply" -> applications()
        "my-id" -> {
            submit("Prepare current cards","/my/id-card/prepare")
            feed("Digital cards","/my/id-card") { c ->
                label(c.str("memberName"),20)
                show(c,"club memberId serial state expiryAt revokedAt")
                if (c.optBoolean("canDownload")) {
                    val path = "/my/id-card/download?id=" + c.str("id")
                    button("Preview ID card") { open("ID card") { image(path+"&format=front") } }
                    save("Save PDF",path+"&format=pdf","Impact-ID.pdf")
                    save("Save front image",path+"&format=front","Impact-ID.png","image/png")
                }
            }
        }
        "member-documents" -> feed("Documents","/membership/documents") { d ->
            label(d.str("title"),19)
            show(d,"kind fileName")
            save("Save document","/membership/documents/"+d.str("id"),d.str("fileName").ifBlank { d.str("title") },
                 d.str("contentType").ifBlank { "application/octet-stream" })
        }
        "my-club-members","directory" -> names(1)
        "announcements" -> feed("Announcements","/communications/announcements") { n ->
            label(n.str("title"),19)
            label(n.str("body"))
            show(n,"publisher organization sendAt")
            val ack = n.optBoolean("acknowledgment")
            if (n.optBoolean(if (ack) "acknowledged" else "seen")) label(if (ack) "Acknowledged" else "Read")
            else submit(if (ack) "Acknowledge" else "Mark read","/communications/announcements/"+n.str("id")+"/acknowledge")
        }
        "finance" -> finance()
        "my-certifications" -> learning()
        "events","my-events" -> events(route)
        "community" -> community()
        "community/opportunities" -> opportunities()
        "networking","networking/profile","networking/connections" -> networking(route)
    }
}

private fun MemberActivity.names(page: Int) {
    load("/membership/my-club-members?page=$page") { data ->
        val names = data.optJSONArray("names") ?: JSONArray()
        label("Page $page · Active members")
        if (names.length() == 0) label("No other active members.")
        repeat(names.length()) { block { label(names.optString(it),18) } }
        if (data.optBoolean("hasMore")) button("Next page") { open("Club members") { names(page+1) } }
    }
}

private fun MemberActivity.account() {
    button("Membership details and privacy") { open("My membership") { membership() } }
    button("Change password") { open("Change password") {
        val old = field("Current password",secret=true)
        val new = field("New password · 12 or more characters",secret=true)
        submit("Update password","/auth/change-password",pop=true) {
            obj("current" to old.text.toString(),"password" to new.text.toString())
        }
    } }
    button("Active sessions") { open("Sessions") {
        feed("Sessions","/auth/sessions") { s ->
            show(s,"device userAgent createdAt expiresAt")
            if (!s.optBoolean("current")) submit("End session","/auth/sessions/"+s.str("id"),"DELETE")
            else label("Current session")
        }
    } }
    load("/auth/me") { me -> block {
        label(me.str("email"),18)
        val edit = form(me,"name phone timeZone")
        val locales = listOf("en","hi","te")
        val themes = listOf("light","dark")
        val locale = select("Portal language",listOf("English","Hindi","Telugu"))
        locale.setSelection(locales.indexOf(me.str("locale")).coerceAtLeast(0))
        val theme = select("Portal theme",themes)
        theme.setSelection(themes.indexOf(me.str("theme")).coerceAtLeast(0))
        submit("Save profile","/users/profile","PUT") {
            val data = edit()
            obj("name" to data.str("name"),"phone" to data.str("phone"),"timeZone" to data.str("timeZone"),
                "locale" to locales[locale.selectedItemPosition],"theme" to themes[theme.selectedItemPosition])
        }
    } }
}

private fun MemberActivity.membership() {
    load("/membership/me") { d ->
        val p = d.optJSONObject("profile")
        if (p == null) submit("Create member profile","/persons/me")
        else block {
            label(p.str("displayName"),20)
            show(p,"legalName")
            p.optJSONObject("professional")?.let { professional ->
                professional.keys().forEach { key -> p.put(key,professional.opt(key)) }
                show(professional,"company designation")
            }
            button("Upload photo · JPEG or PNG up to 200 KB") { choosePhoto() }
            button("Edit member details") { open("Member details") {
                val edit = form(p,"legalName displayName gender maritalStatus spouseName educationLevel qualification institution employmentStatus company designation profession industry website additionalInformation",lists="languages skills interests expertise")
                label("Contact information",19)
                label("Clear a contact value to remove it.")
                p.list("contacts").forEach { label(it.str("kind")+" · "+it.str("value")) }
                val contacts = p.list("contacts").map { form(it,"label value") }
                val email = field("Add email (optional)")
                val phone = field("Add phone (optional)")
                val addresses = p.list("addresses").map {
                    label(it.str("type")+" address",18)
                    form(it,"address city state postalCode country")
                }
                val extra = if (addresses.isEmpty()) form(JSONObject(),"address city state postalCode country") else null
                submit("Save details","/persons/me","PUT",true) {
                    val entries = JSONArray(contacts.map { it() }.filter { it.str("value").isNotEmpty() })
                    if (email.value().isNotEmpty()) entries.put(obj("kind" to "Email","label" to "Personal","value" to email.value()))
                    if (phone.value().isNotEmpty()) entries.put(obj("kind" to "Phone","label" to "Mobile","value" to phone.value()))
                    val places = JSONArray(addresses.map { it() })
                    extra?.invoke()?.let { if (it.str("country").isNotEmpty()) places.put(it.put("type","Residential").put("isPrimary",true)) }
                    edit().put("contacts",entries).put("addresses",places)
                }
            } }
            p.optJSONObject("privacy")?.let { privacy ->
                button("Privacy and preferences") { open("Privacy and preferences") {
                    val edit = form(privacy,"","directoryVisible displayEmail displayPhone professionalVisible birthdayAnnouncements marketing photoVisible allowContactRequests cardNameVisible transactionalEmail")
                    submit("Save preferences","/persons/me/privacy","PUT",true,edit)
                } }
            }
        }
        d.list("memberships").forEach { m -> block {
            label(m.str("club"),19)
            show(m,"number memberNumber category status joinedAt endsAt")
            if (m.str("status") == "Active") {
                val member = "/members/"+m.str("id")
                save("Download ID card","/my/id-card/download-latest?membershipId="+m.str("id"),"Impact-ID.pdf")
                button("Search this club") { open(m.str("club")) {
                    feed("Club members","/membership/me/club-members?clubId="+m.str("clubId"),true) { label(it.str("name"),18) }
                } }
                button("Achievements") { open("Achievements") {
                    load("$member/achievements") { a ->
                        show(a,"verifiedHours projects")
                        a.list("service").forEach { block { show(it,"startsAt hours") } }
                        a.list("certificates").forEach { block { show(it,"number sourceType issuedAt") } }
                    }
                } }
                button("Manage digital identity") { open("Digital identity") {
                    load("$member/cards") { cards ->
                        val current = cards.list("items").firstOrNull { it.isNull("revokedAt") }
                        if (current != null) {
                            show(current,"issuedAt")
                            submit("Revoke current identity","/membership/cards/"+current.str("id")+"/revoke")
                        } else submit("Reissue digital identity","$member/cards/reissue",pop=true) { obj("version" to m.optLong("version")) }
                    }
                } }
            }
        } }
        d.list("clubContacts").forEach { c -> block { show(c,"email phone website") } }
        d.list("notifications").forEach { n -> block { show(n,"subject body status") } }
        d.list("transfers").forEach { t -> block {
            show(t,"fromClub toClub status reason")
            if (t.str("status").startsWith("Pending") || t.str("status") in listOf("Scheduled","Blocked")) submit("Cancel transfer","/membership/transfers/"+t.str("id")+"/cancel") { obj("version" to t.optLong("version")) }
        } }
        d.list("contactRequests").forEach { r -> block {
            show(r,"requester message status")
            if (r.str("status") == "Pending") respond("/membership/contact-requests/"+r.str("id")+"/respond")
        } }
        button("My applications") { open("Applications") { applications() } }
    }
}

private fun MemberActivity.applications() {
    val base = "/membership/applications"
    button("Start an application") { open("Find a club") {
        feed("Find a club","/membership/catalog",true,"clubs") { club ->
            label(club.str("name"),19)
            show(club,"city country")
            button("Choose club") { open(club.str("name")) {
                load("/membership/catalog?tenantId="+club.str("tenantId")) { data ->
                    val choices = data.list("categories")
                    if (choices.isEmpty()) label("No active membership categories.")
                    else {
                        val category = select("Category",choices.map { it.str("name") })
                        val text = field("Why do you want to join?")
                        submit("Save draft",base,pop=true) {
                            obj("clubId" to club.str("id"),"categoryId" to choices[category.selectedItemPosition].str("id"),"statement" to text.value())
                        }
                    }
                }
            } }
        }
    } }
    feed("Applications","$base?mine=true") { row ->
        label(row.str("club"),19)
        show(row,"category region status createdAt")
        val path = base+"/"+row.str("id")
        button("Review application") { open("Application") {
            load(path) { detail ->
                val a = detail.optJSONObject("application") ?: detail
                val version = obj("version" to a.optLong("version"))
                show(a,"status statement")
                detail.list("decisions").forEach { show(it,"decision comment") }
                if (a.str("status") in listOf("Draft","Changes Requested")) {
                    val text = field("Edit statement",a.str("statement"))
                    submit("Save changes",path,"PUT") {
                        obj("version" to a.optLong("version"),"clubId" to a.str("clubId"),"categoryId" to a.str("categoryId"),"statement" to text.value())
                    }
                    submit("Submit saved application","$path/submit",pop=true) { version }
                }
                if (a.str("status") in listOf("Draft","Submitted","Under Review","Changes Requested"))
                    submit("Withdraw application","$path/withdraw",pop=true) { version }
            }
        } }
    }
}
