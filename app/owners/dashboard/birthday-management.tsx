
"use client";

import { useMemo, useState } from "react";

type Customer = {
  id: string;
  name: string;
  email: string;
  dateOfBirth: string | null;
};

type BirthdayManagementProps = {
  customers: Customer[];
  onUpdated: (customerId: string, dateOfBirth: string) => void;
};

export default function BirthdayManagement({
  customers,
  onUpdated,
}: BirthdayManagementProps) {
  const [search, setSearch] = useState("");
  const [editingCustomer, setEditingCustomer] =
    useState<Customer | null>(null);
  const [birthday, setBirthday] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const registeredCustomers = useMemo(
    () =>
      customers.filter(
        (customer) => Boolean(customer.dateOfBirth)
      ),
    [customers]
  );

  const filteredCustomers = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return registeredCustomers;

    return registeredCustomers.filter(
      (customer) =>
        customer.name.toLowerCase().includes(term) ||
        customer.email.toLowerCase().includes(term)
    );
  }, [registeredCustomers, search]);

  function formatBirthday(value: string) {
    return new Date(`${value}T12:00:00`).toLocaleDateString(
      "en-GB",
      {
        day: "numeric",
        month: "long",
        year: "numeric",
      }
    );
  }

  function openEditor(customer: Customer) {
    setEditingCustomer(customer);
    setBirthday(customer.dateOfBirth || "");
    setMessage("");
    setError("");
  }

  function closeEditor() {
    if (saving) return;

    setEditingCustomer(null);
    setBirthday("");
    setMessage("");
    setError("");
  }

  async function saveBirthday() {
    setMessage("");
    setError("");

    if (!editingCustomer) return;

    if (!birthday) {
      setError("Please enter a date of birth.");
      return;
    }

    if (birthday > new Date().toISOString().slice(0, 10)) {
      setError("The date of birth cannot be in the future.");
      return;
    }

    try {
      setSaving(true);

      const response = await fetch(
        "/api/owners-customer-dob",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({
            customerId: editingCustomer.id,
            dateOfBirth: birthday,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to update this birthday."
        );
      }

      onUpdated(editingCustomer.id, result.dateOfBirth);

      setMessage("Customer birthday updated successfully!");

      setEditingCustomer(null);
      setBirthday("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section style={styles.section}>
      <div style={styles.header}>
        <div>
          <p style={styles.eyebrow}>CUSTOMER RECORDS</p>
          <h2 style={styles.heading}>BIRTHDAY MANAGEMENT.</h2>
          <p style={styles.description}>
            Manage registered customer birthdays. Only owners
            can correct a birthday after registration.
          </p>
        </div>

        <div style={styles.total}>
          <strong>{registeredCustomers.length}</strong>
          <span>REGISTERED</span>
        </div>
      </div>

      <div style={styles.searchWrap}>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer name or email..."
          style={styles.search}
        />
      </div>

      {message && (
        <p style={styles.success}>{message}</p>
      )}

      <div style={styles.tableWrap}>
        <table style={styles.table}>
          <thead>
            <tr>
              <th style={styles.th}>CUSTOMER</th>
              <th style={styles.th}>EMAIL</th>
              <th style={styles.th}>DATE OF BIRTH</th>
              <th style={styles.th}>ACTION</th>
            </tr>
          </thead>

          <tbody>
            {filteredCustomers.map((customer) => (
              <tr key={customer.id}>
                <td style={styles.td}>
                  <strong>{customer.name}</strong>
                </td>

                <td style={styles.td}>
                  {customer.email || "—"}
                </td>

                <td style={styles.td}>
                  {customer.dateOfBirth
                    ? formatBirthday(customer.dateOfBirth)
                    : "—"}
                </td>

                <td style={styles.td}>
                  <button
                    type="button"
                    style={styles.editButton}
                    onClick={() => openEditor(customer)}
                  >
                    EDIT DOB
                  </button>
                </td>
              </tr>
            ))}

            {filteredCustomers.length === 0 && (
              <tr>
                <td style={styles.empty} colSpan={4}>
                  {registeredCustomers.length === 0
                    ? "No customers have registered a birthday yet."
                    : "No matching customers found."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editingCustomer && (
        <div style={styles.overlay}>
          <div
            style={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="birthday-edit-heading"
          >
            <p style={styles.eyebrow}>OWNER ACCESS</p>

            <h3
              id="birthday-edit-heading"
              style={styles.modalHeading}
            >
              EDIT CUSTOMER BIRTHDAY
            </h3>

            <p style={styles.customerName}>
              {editingCustomer.name}
            </p>

            <p style={styles.customerEmail}>
              {editingCustomer.email}
            </p>

            <label
              htmlFor="owner-customer-dob"
              style={styles.label}
            >
              Correct date of birth
            </label>

            <input
              id="owner-customer-dob"
              type="date"
              value={birthday}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(event) => {
                setBirthday(event.target.value);
                setError("");
              }}
              style={styles.dateInput}
            />

            {error && (
              <p style={styles.error}>{error}</p>
            )}

            <button
              type="button"
              onClick={saveBirthday}
              disabled={saving}
              style={{
                ...styles.saveButton,
                opacity: saving ? 0.6 : 1,
              }}
            >
              {saving ? "SAVING..." : "SAVE CORRECTION"}
            </button>

            <button
              type="button"
              onClick={closeEditor}
              disabled={saving}
              style={styles.cancelButton}
            >
              CANCEL
            </button>
          </div>
        </div>
      )}

      <p style={styles.note}>
        Birthday corrections are restricted to authenticated
        owners. Customer accounts cannot change an already
        registered birthday.
      </p>
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  section: {
    background: "#FFFFFF",
    border: "2px solid #111111",
    borderRadius: "14px",
    padding: "25px",
    marginBottom: "45px",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "20px",
    flexWrap: "wrap",
    marginBottom: "24px",
  },
  eyebrow: {
    color: "#398900",
    fontSize: "10px",
    fontWeight: 950,
    letterSpacing: "2px",
  },
  heading: {
    fontSize: "clamp(22px, 4vw, 32px)",
    fontWeight: 950,
    letterSpacing: "-1px",
    margin: "8px 0",
  },
  description: {
    fontSize: "13px",
    color: "#666666",
    lineHeight: 1.6,
    maxWidth: "550px",
  },
  total: {
    display: "flex",
    flexDirection: "column",
    background: "#111111",
    color: "#B4FF00",
    padding: "14px 20px",
    borderRadius: "9px",
    minWidth: "105px",
    textAlign: "center",
  },
  searchWrap: {
    marginBottom: "16px",
  },
  search: {
    width: "100%",
    boxSizing: "border-box",
    padding: "14px",
    border: "1px solid #CCC3BA",
    borderRadius: "8px",
    fontSize: "14px",
  },
  tableWrap: {
    overflowX: "auto",
    border: "1px solid #E5E5E5",
    borderRadius: "9px",
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    minWidth: "650px",
  },
  th: {
    background: "#111111",
    color: "#B4FF00",
    padding: "14px",
    textAlign: "left",
    fontSize: "10px",
    letterSpacing: "1px",
  },
  td: {
    padding: "14px",
    borderBottom: "1px solid #EEEEEE",
    fontSize: "12px",
  },
  editButton: {
    background: "#B4FF00",
    color: "#111111",
    border: "1px solid #111111",
    borderRadius: "6px",
    padding: "9px 12px",
    fontSize: "10px",
    fontWeight: 950,
    cursor: "pointer",
  },
  empty: {
    padding: "25px",
    textAlign: "center",
    color: "#777777",
    fontSize: "13px",
  },
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.65)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "20px",
    zIndex: 1000,
  },
  modal: {
    width: "100%",
    maxWidth: "420px",
    background: "#FFFFFF",
    borderRadius: "14px",
    padding: "26px",
    boxSizing: "border-box",
  },
  modalHeading: {
    fontSize: "21px",
    fontWeight: 950,
    margin: "12px 0",
  },
  customerName: {
    fontSize: "15px",
    fontWeight: 800,
    marginBottom: "4px",
  },
  customerEmail: {
    color: "#777777",
    fontSize: "12px",
    marginTop: 0,
  },
  label: {
    display: "block",
    fontSize: "12px",
    fontWeight: 800,
    margin: "22px 0 8px",
  },
  dateInput: {
    width: "100%",
    height: "50px",
    boxSizing: "border-box",
    padding: "10px",
    border: "1px solid #CCC3BA",
    borderRadius: "8px",
    fontSize: "15px",
  },
  saveButton: {
    width: "100%",
    marginTop: "18px",
    padding: "15px",
    background: "#45E017",
    color: "#111111",
    border: 0,
    borderRadius: "8px",
    fontWeight: 950,
    cursor: "pointer",
  },
  cancelButton: {
    width: "100%",
    marginTop: "9px",
    padding: "13px",
    background: "#FFFFFF",
    color: "#555555",
    border: "1px solid #CCCCCC",
    borderRadius: "8px",
    fontWeight: 800,
    cursor: "pointer",
  },
  success: {
    color: "#187A13",
    fontSize: "13px",
    fontWeight: 800,
  },
  error: {
    color: "#B42318",
    fontSize: "12px",
  },
  note: {
    color: "#777777",
    fontSize: "11px",
    lineHeight: 1.6,
    marginTop: "18px",
  },
};
