import { CHECKOUT_OPEN, PLANS } from "./plans.js";
import { element } from "./api.js";

const SVG = "http://www.w3.org/2000/svg";
const stars = document.getElementById("halo-stars");
const cards = [...document.querySelectorAll("[data-tier]")];

// Twelve stars for twelve months: one is lit for monthly, all for annual.
for (let month = 0; month < 12; month += 1) {
  const angle = ((month - 5.5) / 5.5) * 0.84;
  // The group places the star, so scaling the star does not move it.
  const place = document.createElementNS(SVG, "g");
  place.setAttribute("transform", `translate(${460 + 560 * Math.sin(angle)} ${590 - 560 * Math.cos(angle)})`);
  place.style.setProperty("--i", month);
  const star = document.createElementNS(SVG, "path");
  star.setAttribute("d", "M0-10Q1-1 10 0Q1 1 0 10Q-1 1-10 0Q-1-1 0-10Z");
  place.append(star);
  stars.append(place);
}

function show(interval, announce) {
  const annual = interval === "year";
  document.body.dataset.interval = interval;
  for (const card of cards) {
    const plan = PLANS[card.dataset.tier];
    const offer = plan[interval];
    card.querySelector("[data-price]").textContent = offer.price;
    card.querySelector("[data-unit]").textContent = interval;
    card.querySelector("[data-detail]").textContent = annual
      ? `About ${offer.perMonth} a month. Renews every year until you cancel.`
      : "Renews every month until you cancel.";

    const label = `Choose ${plan.name} ${annual ? "annual" : "monthly"}`;
    card.querySelector("[data-action]").replaceChildren(CHECKOUT_OPEN
      ? element("a", label, { href: offer.checkout, class: "button", rel: "noopener noreferrer" })
      : element("button", label, { type: "button", class: "button", disabled: "", "aria-describedby": "notice" }));
  }
  if (announce) {
    document.getElementById("change").textContent =
      `Celestial ${PLANS.celestial[interval].price}, Infinity ${PLANS.infinity[interval].price}, Canadian dollars per ${interval}.`;
  }
}

document.getElementById("notice").hidden = CHECKOUT_OPEN;
for (const input of document.querySelectorAll("input[name=interval]")) {
  input.addEventListener("change", () => show(input.value, true));
}
// Browsers can restore the previous choice when returning from Stripe.
show(document.querySelector("input[name=interval]:checked").value, false);
