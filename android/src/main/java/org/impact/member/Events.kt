package org.impact.member

import org.json.JSONObject

fun MemberActivity.events(route: String) {
    button("My registrations") { open("My registrations") {
        feed("My registrations","/my/registrations",cursor=true) { r ->
            eventInfo(r)
            val base = "/events/"+r.str("eventId")+"/registrations/"+r.str("id")
            if (r.str("status") == "Confirmed") button("Show QR pass") {
                open("Event pass") {
                    eventInfo(r)
                    val basePath = "/events/"+r.str("eventId")
                    loadTicket(basePath,r.str("id"))
                }
            }
            if (r.str("status") == "Pending Payment") submit("Get registration invoice","/finance/registrations/"+r.str("id")+"/invoice")
            if (r.str("status") == "Confirmed") button("Choose sessions") { open("Replace session choices") {
                load("/events/"+r.str("eventId")) { d ->
                    val choices = d.list("sessions").map { session ->
                        session.str("id") to check(session.str("title"),false)
                    }
                    if (choices.isEmpty()) label("No sessions available.")
                    else {
                        label("Saving replaces all previous choices.")
                        submit("Replace bookings","$base/sessions",pop=true) {
                            obj("sessionIds" to org.json.JSONArray(choices.filter { it.second.isChecked }.map { it.first }))
                        }
                    }
                }
            } }
            if (r.str("status") == "Offered") submit("Accept offer","$base/accept-offer")
            if (r.str("status") !in listOf("Cancelled","Rejected","Expired")) submit("Cancel registration","$base/cancel")
        }
    } }
    button("My event duties") { open("My event duties") {
        feed("Event duties","/my/event-duties") { r ->
            eventInfo(r)
            show(r,"role capability taskStatus responsibilities")
        }
    } }
    if (route == "my-events") {
        feed("Invitations","/my/invitations",cursor=true) { r ->
            eventInfo(r)
            show(r,"rsvp expiresAt")
            val id = r.str("eventId")
            listOf("Going","Maybe","Not Going").forEach { answer ->
                if (r.str("rsvp") != answer) submit("RSVP · $answer","/events/$id/rsvps") { obj("response" to answer) }
            }
            eventDetails(id,r.str("title"))
        }
    } else feed("Events","/events",true,cursor=true) { r ->
        eventInfo(r)
        show(r,"organizer registrationWindow myStatus")
        eventDetails(r.str("id"),r.str("title"))
    }
}

private fun MemberActivity.eventInfo(r: JSONObject) {
    label(r.str("title"),19)
    show(r,"startsAt endsAt venue organization status")
}

private fun MemberActivity.eventDetails(id: String, name: String) {
    button("Event details") { open(name) {
        load("/events/$id") { d ->
            val e = d.optJSONObject("eventInfo") ?: d
            show(e,"description startsAt endsAt timeZone venue address venueType capacity registrationEndsAt")
            show(d,"organizer registrationWindow myRsvp")
            val registration = d.optJSONObject("myRegistration")
            if (registration != null && registration.str("status") != "Cancelled") {
                show(registration,"status category companions")
                return@load
            }
            if (d.str("registrationWindow") != "Open") return@load
            val answers = questions(e.str("fields"))
            val max = e.optInt("maxCompanions")
            val companions = if (max > 0) field("Companion names · one per line, up to $max") else null
            val sessions = d.list("sessions").map { s ->
                show(s,"startsAt endsAt")
                s.str("id") to check(s.str("title").ifBlank { s.str("name") },false)
            }
            val dietary = field("Dietary requirements")
            val accessibility = field("Accessibility requirements")
            val emergency = field("Emergency contact")
            submit("Register for event","/events/$id/registrations",pop=true) {
                val guests = companions?.value()?.lines()?.filter { it.isNotBlank() }.orEmpty()
                obj("companions" to guests.size,"guestNames" to org.json.JSONArray(guests),"responses" to answers(),
                    "sessionIds" to org.json.JSONArray(sessions.filter { it.second.isChecked }.map { it.first }),
                    "dietary" to dietary.value(),"accessibility" to accessibility.value(),"emergency" to emergency.value())
            }
        }
    } }
}

fun MemberActivity.finance() {
    load("/my/finance") { d ->
        label("Balances",19)
        if (d.list("balances").isEmpty()) label("No balances.")
        d.list("balances").forEach { b -> block {
            label(b.str("currency")+" "+b.str("outstanding")+" outstanding",19)
            show(b,"due")
        } }
        label("Invoices",19)
        d.list("invoices").forEach { i -> block {
            label(i.str("number"),18)
            show(i,"purpose date dueOn currency total paid credited outstanding paymentStatus")
            button("Invoice details") { open("Invoice "+i.str("number")) {
                val path = "/finance/invoices/"+i.str("id")
                load(path) { detail ->
                    label(detail.str("entityName"),19)
                    val invoice = detail.optJSONObject("invoice") ?: i
                    show(invoice,"customer date dueOn currency total outstanding paymentStatus")
                    detail.list("lines").forEach { line -> block { show(line,"description quantity rate discount total") } }
                    if (detail.optBoolean("paymentAvailable") && invoice.optDouble("outstanding",0.0) > 0) checkout(path)
                }
            } }
            save("Save invoice","/finance/invoices/"+i.str("id")+"/pdf","Invoice.pdf")
        } }
        label("Payments",19)
        d.list("payments").forEach { p -> block {
            label(p.str("currency")+" "+p.str("amount"),18)
            show(p,"date method reference status refunded")
            if (p.str("status") == "Verified") save("Save receipt","/finance/payments/"+p.str("id")+"/receipt","Receipt.pdf")
        } }
    }
}

fun MemberActivity.learning() {
    load("/portal/me") { me ->
        label(me.str("name"),19)
        if (!me.optBoolean("enrolled") && !me.optBoolean("clubMember")) submit("Enroll in learning portal","/portal/enroll")
        else button("My certificates") { open("My certificates") {
            feed("Certificates","/member-certifications") { row ->
                label(row.str("program"),19)
                show(row,"status")
                row.optJSONObject("certification")?.let { c ->
                    show(c,"number certificateNumber issuedOn completedOn expiresOn verificationUrl")
                    if (row.optBoolean("downloadable")) save("Save certificate","/member-certifications/"+c.str("id")+"/download","Certificate.pdf")
                }
            }
        } }
        load("/portal/registrations") { registrations ->
            val ids = registrations.optJSONArray("items")
            val registered = (0 until (ids?.length() ?: 0)).map { ids?.optString(it) }.toSet()
            label("Training programs",19)
            feed("Programs","/certifications") { p ->
                label(p.str("name"),18)
                show(p,"description duration")
                if (p.str("id") in registered) label("Registered")
                else button("Register") { open(p.str("name")) {
                    val name = field("Name",me.str("name"))
                    val phone = field("Phone",me.str("phone"))
                    submit("Confirm registration","/portal/registrations",pop=true) {
                        obj("programId" to p.str("id"),"name" to name.value(),"phone" to phone.value())
                    }
                } }
            }
        }
    }
}

private fun MemberActivity.questions(schema: String): () -> String {
    val fields = runCatching { org.json.JSONArray(schema).rows() }.getOrDefault(emptyList())
    val values = mutableMapOf<String, () -> Any?>()
    fields.forEach { q ->
        val key = q.str("key")
        val name = q.str("label") + if (q.optBoolean("required")) " *" else ""
        when (q.str("type")) {
            "Multiple choice" -> {
                label(name)
                val options = q.optJSONArray("options")
                val checks = (0 until (options?.length() ?: 0)).map { check(options!!.optString(it),false) }
                values[key] = { org.json.JSONArray(checks.filter { it.isChecked }.map { it.text.toString() }) }
            }
            "Rating","Single choice" -> {
                val options = q.optJSONArray("options")
                val list = if (q.str("type") == "Rating") (1..5).map { it.toString() }
                    else (0 until (options?.length() ?: 0)).map { options!!.optString(it) }
                val picker = select(name,listOf("Choose an answer")+list)
                values[key] = {
                    when {
                        picker.selectedItemPosition <= 0 -> null
                        q.str("type") == "Rating" -> picker.selectedItemPosition
                        else -> picker.selectedItem.toString()
                    }
                }
            }
            else -> {
                val input = field(name)
                values[key] = { input.value().ifBlank { null } }
            }
        }
    }
    return { JSONObject().apply { values.forEach { (key,read) -> put(key,read()) } }.toString() }
}
