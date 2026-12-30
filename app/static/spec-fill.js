/* THEMIS question controls: a choice of the master's with a place of its own
   to fill ("As per drawing no. <Insert number>") is not taken as it stands.
   Picking it copies its words into the question's box, with the place in
   angle brackets selected, so the engineer types over it. */
(function () {
  document.addEventListener("change", function (e) {
    var pick = e.target;
    if (!pick.hasAttribute || !pick.hasAttribute("data-fill") || !pick.checked) return;
    var pills = pick.closest(".spec-pills");
    var box = pills && pills.querySelector("[data-pick-free]");
    if (!box) return;
    var words = pick.value;
    if (pick.type === "checkbox") {
      pick.checked = false;
      if (box.value.trim()) words = box.value.trim().replace(/[,;]\s*$/, "") + ", " + words;
    } else {
      var free = box.parentNode.querySelector("input[type=radio]");
      if (free) free.checked = true;
    }
    box.value = words;
    box.focus();
    var at = words.indexOf("<"), to = words.indexOf(">", at);
    if (at >= 0 && to > at && box.setSelectionRange) box.setSelectionRange(at, to + 1);
  });
})();
