import pytest

from app.requests import Full, NotAllowed, RequestBook


def make(book, sender="lakeside", to="eastside", for_place=None, group="AB-", units=2):
    return book.create(sender, to, for_place or to, group, units)


def run(book, id, *steps):
    return [book.apply(id, site, event).state for site, event in steps]


def test_happy_path_reaches_received():
    book = RequestBook()
    r = make(book)
    assert r.state == "sent"
    assert run(book, r.id, ("eastside", "alarm_on"), ("eastside", "call"), ("lakeside", "answer"),
               ("eastside", "hang_up"), ("eastside", "on_the_way"), ("lakeside", "received")) == [
        "alarm_on", "calling", "talking", "confirmed", "on_the_way", "received"]


def test_hospital_cannot_send_alarm_on():
    book = RequestBook()
    r = make(book)
    with pytest.raises(NotAllowed):
        book.apply(r.id, "lakeside", "alarm_on")
    assert r.state == "sent"


def test_bank_cannot_answer_its_own_call():
    book = RequestBook()
    r = make(book)
    run(book, r.id, ("eastside", "alarm_on"), ("eastside", "call"))
    with pytest.raises(NotAllowed):
        book.apply(r.id, "eastside", "answer")


def test_a_site_outside_the_request_can_do_nothing():
    book = RequestBook()
    r = make(book)
    for event in ("alarm_on", "move_on", "hang_up"):
        with pytest.raises(NotAllowed):
            book.apply(r.id, "riverside", event)


def test_received_before_on_the_way_is_refused():
    book = RequestBook()
    r = make(book)
    run(book, r.id, ("eastside", "alarm_on"), ("eastside", "call"), ("lakeside", "answer"), ("lakeside", "hang_up"))
    with pytest.raises(NotAllowed):
        book.apply(r.id, "lakeside", "received")


def test_unanswered_call_goes_back_to_the_alarm():
    book = RequestBook()
    r = make(book)
    assert run(book, r.id, ("eastside", "alarm_on"), ("eastside", "call"), ("eastside", "hang_up")) == [
        "alarm_on", "calling", "alarm_on"]


def test_move_on_before_talking_only():
    book = RequestBook()
    early = make(book)
    assert run(book, early.id, ("lakeside", "move_on")) == ["moved_on"]
    talking = make(book, group="O-")
    run(book, talking.id, ("eastside", "alarm_on"), ("eastside", "call"), ("lakeside", "answer"))
    with pytest.raises(NotAllowed):
        book.apply(talking.id, "lakeside", "move_on")


def test_same_request_twice_returns_same_id():
    book = RequestBook()
    assert make(book).id == make(book).id
    assert len(book.all()) == 1


def test_a_finished_request_can_be_asked_again():
    book = RequestBook()
    first = make(book)
    book.apply(first.id, "lakeside", "move_on")
    assert make(book).id != first.id


def test_two_hospitals_same_bank_listed_in_order_asked():
    book = RequestBook()
    make(book, sender="lakeside")
    make(book, sender="northgate", group="B-", units=1)
    assert [r.sender for r in book.all() if r.to == "eastside"] == ["lakeside", "northgate"]


def test_register_passes_on_for_hilltop():
    book = RequestBook()
    r = make(book, to="register", for_place="hilltop")
    assert run(book, r.id, ("register", "alarm_on")) == ["alarm_on"]


def test_unknown_request_is_refused():
    with pytest.raises(NotAllowed):
        RequestBook().apply("nope", "eastside", "alarm_on")


def confirmed(book):
    r = make(book)
    run(book, r.id, ("eastside", "alarm_on"), ("eastside", "call"), ("lakeside", "answer"), ("eastside", "hang_up"))
    return r


@pytest.mark.parametrize("who", ["lakeside", "eastside"])
def test_hospital_collects_and_either_side_can_close(who):
    book = RequestBook()
    assert run(book, confirmed(book).id, ("eastside", "collect"), (who, "received")) == ["collecting", "received"]


def test_no_longer_needed_after_the_call():
    book = RequestBook()
    assert run(book, confirmed(book).id, ("eastside", "not_needed")) == ["not_needed"]


def test_only_the_hospital_can_cancel_and_not_in_the_middle_of_the_call():
    book = RequestBook()
    r = make(book)
    with pytest.raises(NotAllowed):
        book.apply(r.id, "eastside", "cancel")
    assert run(book, r.id, ("lakeside", "cancel")) == ["cancelled"]
    talking = make(book)
    run(book, talking.id, ("eastside", "alarm_on"), ("eastside", "call"), ("lakeside", "answer"))
    with pytest.raises(NotAllowed):
        book.apply(talking.id, "lakeside", "cancel")


@pytest.mark.parametrize("how", ["on_the_way", "collect"])
def test_blood_that_never_comes_can_be_cancelled_by_the_hospital_only(how):
    book = RequestBook()
    r = confirmed(book)
    book.apply(r.id, "eastside", how)
    with pytest.raises(NotAllowed):
        book.apply(r.id, "eastside", "cancel")
    assert run(book, r.id, ("lakeside", "cancel")) == ["cancelled"]


def test_a_bank_whose_call_was_not_answered_can_stop_its_alarm():
    book = RequestBook()
    r = make(book)
    run(book, r.id, ("eastside", "alarm_on"))
    with pytest.raises(NotAllowed):
        book.apply(r.id, "eastside", "stop_alarm")  # it has to try first
    assert run(book, r.id, ("eastside", "call"), ("eastside", "hang_up"), ("eastside", "stop_alarm")) == ["calling", "alarm_on", "moved_on"]


def test_finished_requests_make_place_for_new_ones():
    book = RequestBook(most=2)
    first, second = make(book), make(book, group="O-")
    with pytest.raises(Full):
        make(book, group="O+")
    book.apply(first.id, "lakeside", "cancel")
    third = make(book, group="O+")
    assert [r.id for r in book.all()] == [second.id, third.id]


def test_every_step_keeps_the_moment_it_first_happened():
    ticks = iter([100.0, 104.5, 110.0, 112.0, 120.0, 125.0])
    book = RequestBook(clock=lambda: next(ticks))
    r = make(book)
    run(book, r.id, ("eastside", "alarm_on"), ("eastside", "call"), ("eastside", "hang_up"), ("eastside", "call"), ("lakeside", "answer"))
    # The alarm came back after they hung up, but it first rang at 104.5.
    assert r.public()["times"] == {"sent": 100000, "alarm_on": 104500, "calling": 110000, "talking": 125000}


def test_a_refused_step_leaves_no_time():
    book = RequestBook()
    r = make(book)
    with pytest.raises(NotAllowed):
        book.apply(r.id, "lakeside", "alarm_on")
    assert list(r.public()["times"]) == ["sent"]
