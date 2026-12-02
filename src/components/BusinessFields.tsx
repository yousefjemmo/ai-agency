type Values = Partial<Record<
  "name" | "category" | "city" | "postalCode" | "address" | "mapsUrl" | "phone" | "email" |
  "openingHours" | "rating" | "reviewCount" | "ownerNotes",
  string | number | null
>>;

const CATEGORIES = [
  "Restaurant", "Café", "Barbershop", "Hair salon", "Beauty salon", "Cleaning company", "Mechanic",
  "Construction company", "Local contractor", "Retail shop", "Local service provider",
];

export function BusinessFields({ v = {} }: { v?: Values }) {
  const val = (k: keyof Values) => (v[k] ?? "").toString();
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Business name *</label>
        <input className="input" id="name" name="name" required minLength={2} defaultValue={val("name")} />
      </div>
      <div>
        <label className="label" htmlFor="category">Category</label>
        <input className="input" id="category" name="category" list="categories" defaultValue={val("category")} />
        <datalist id="categories">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div>
        <label className="label" htmlFor="phone">Phone</label>
        <input className="input" id="phone" name="phone" defaultValue={val("phone")} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="address">Street address</label>
        <input className="input" id="address" name="address" defaultValue={val("address")} />
      </div>
      <div>
        <label className="label" htmlFor="postalCode">Postal code</label>
        <input className="input" id="postalCode" name="postalCode" inputMode="numeric" defaultValue={val("postalCode")} />
      </div>
      <div>
        <label className="label" htmlFor="city">City</label>
        <input className="input" id="city" name="city" defaultValue={val("city")} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="mapsUrl">Google Maps link</label>
        <input className="input" id="mapsUrl" name="mapsUrl" type="url" placeholder="https://maps.app.goo.gl/…" defaultValue={val("mapsUrl")} />
      </div>
      <div>
        <label className="label" htmlFor="rating">Google rating (0–5)</label>
        <input className="input" id="rating" name="rating" inputMode="decimal" placeholder="4,7" defaultValue={val("rating")} />
      </div>
      <div>
        <label className="label" htmlFor="reviewCount">Number of reviews</label>
        <input className="input" id="reviewCount" name="reviewCount" inputMode="numeric" defaultValue={val("reviewCount")} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="email">Public email (if the business published one)</label>
        <input className="input" id="email" name="email" type="email" defaultValue={val("email")} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="openingHours">Opening hours</label>
        <textarea className="input" id="openingHours" name="openingHours" rows={2} placeholder="Mo–Fr 9–18, Sa 9–14" defaultValue={val("openingHours")} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="ownerNotes">Your notes for the team</label>
        <textarea className="input" id="ownerNotes" name="ownerNotes" rows={3} placeholder="Anything you noticed: style, services, photos on Instagram…" defaultValue={val("ownerNotes")} />
      </div>
    </div>
  );
}
