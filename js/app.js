alert("APP JS STARTED");
console.log("APP JS LOADED SUCCESSFULLY");

const SUPABASE_URL = 'https://cfniwbkiuhbnkefdwwvt.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_huLkqeHqLaWzTZ97DL6csg_Ih8wVE1e';

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);

console.log('Supabase connected successfully!');

let currentUser = null;
let currentRole = null;
let currentBusinessId = null;
// Charts
let salesChart = null;
let expenseChart = null;
let profitChart = null;

function showLogin() {
    document.body.classList.remove('logged-in');
    currentUser = null;
    currentRole = null;
    currentBusinessId = null;
}

async function handleSignedIn(user) {
    try {
        const { data: membership, error } = await supabaseClient
            .from('business_members')
            .select('business_id, role')
            .eq('user_id', user.id)
            .limit(1)
            .maybeSingle();

        if (error) throw error;

        if (!membership) {
            alert('You are not a member of any business.');
            await supabaseClient.auth.signOut();
            return;
        }

        currentUser = user;
        currentRole = membership.role;
        currentBusinessId = membership.business_id;

        document.body.classList.add('logged-in');

        const userInfo = document.getElementById('userInfo');

        if (userInfo) {
            userInfo.textContent = user.email + ' (' + currentRole + ')';
        }

        if (!document.querySelector('.ingredient-row')) {
            addIngredientRow();
        }

        await refresh();

    } catch (error) {
        console.error(error);
        alert('Login setup failed: ' + error.message);
        await supabaseClient.auth.signOut();
    }
}

// Login
document.getElementById('loginForm').onsubmit = async function (e) {
    e.preventDefault();

    const btn = document.getElementById('loginBtn');
    const msg = document.getElementById('loginMessage');

    if (!msg) {
        alert('Login message element missing. Please check login HTML.');
        return;
    }

    btn.disabled = true;
    btn.textContent = 'Logging in...';
    msg.textContent = '';

    try {
        const email = document.getElementById('loginEmail').value;
        const password = document.getElementById('loginPassword').value;

        const { data, error } =
            await supabaseClient.auth.signInWithPassword({
                email,
                password
            });

        console.log("LOGIN DATA:", data);
        console.log("LOGIN ERROR:", error);

        if (error) {
            console.error(error);
            throw error;
        }

        console.log("USER:", data.user);

        await handleSignedIn(data.user);

    } catch (error) {
        msg.textContent = error.message;
        msg.style.color = '#b42318';
    } finally {
        btn.disabled = false;
        btn.textContent = 'Login';
    }
};

// Logout
document.getElementById('logoutBtn').onclick = async function () {
    if (!confirm('Do you want to logout?')) return;

    const { error } = await supabaseClient.auth.signOut();

    if (error) {
        alert(error.message);
    } else {
        showLogin();
    }
};

// Restore existing login session
let handlingLogin = false;

supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || !session) {
        handlingLogin = false;
        showLogin();
        return;
    }

    if (
        (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') &&
        session.user &&
        !handlingLogin
    ) {
        handlingLogin = true;

        setTimeout(async () => {
            try {
                await handleSignedIn(session.user);
            } finally {
                handlingLogin = false;
            }
        }, 0);
    }
});

showLogin();

const savedLimit =
    localStorage.getItem('lowStockLimit');

if (savedLimit) {
    const lowStockInput =
        document.getElementById('lowStockLimit');

    if (lowStockInput) {
        lowStockInput.value = savedLimit;
    }
}

const lowStockInput =
    document.getElementById('lowStockLimit');

if (lowStockInput) {
    lowStockInput.addEventListener(
        'change',
        function () {
            localStorage.setItem(
                'lowStockLimit',
                this.value
            );

            refresh();
        }
    );
}

const $ = s => document.querySelector(s);
const today = () => new Date().toISOString().slice(0, 10);
// Convert JavaScript camelCase fields to Supabase column names.
function toDatabaseRow(store, obj) {
    const row = { ...obj };

    const maps = {
        batches: {
            ownerRate: 'owner_rate',
            paidLabour: 'paid_labour',
            totalCost: 'total_cost',
            ingredientCost: 'ingredient_cost',
            ownerCost: 'owner_cost'
        },
        sales: {
            saleType: 'sale_type'
        }
    };

    for (const [jsName, dbName] of Object.entries(maps[store] || {})) {
        if (Object.prototype.hasOwnProperty.call(row, jsName)) {
            row[dbName] = row[jsName];
            delete row[jsName];
        }
    }

    return row;
}

// Convert Supabase columns back to JavaScript names.
function fromDatabaseRow(store, row) {
    const result = { ...row };

    const maps = {
        batches: {
            owner_rate: 'ownerRate',
            paid_labour: 'paidLabour',
            total_cost: 'totalCost',
ingredient_cost: 'ingredientCost',
            owner_cost: 'ownerCost'
        },
        sales: {
            sale_type: 'saleType'
        }
    };

    for (const [dbName, jsName] of Object.entries(maps[store] || {})) {
        if (Object.prototype.hasOwnProperty.call(result, dbName)) {
            result[jsName] = result[dbName];
            delete result[dbName];
        }
    }

    return result;
}

async function addSupabase(store, obj) {
    if (!currentUser || !currentBusinessId) {
        throw new Error('Please login before saving data.');
    }

    const payload = toDatabaseRow(store, {
        ...obj,
        owner_id: currentUser.id,
        business_id: currentBusinessId
    });

    const { data, error } = await supabaseClient
        .from(store)
        .insert(payload)
        .select()
        .single();

    if (error) throw error;

    return fromDatabaseRow(store, data);
}

async function all(store) {
    if (!currentBusinessId) return [];

    const { data, error } = await supabaseClient
        .from(store)
        .select('*')
        .eq('business_id', currentBusinessId);

    if (error) {
        console.error('LOAD ERROR (' + store + '):', error);
        throw error;
    }

    return (data || []).map(row => fromDatabaseRow(store, row));
}

async function update(store, obj) {
    if (!currentUser || !currentBusinessId) {
        throw new Error('Please login before updating data.');
    }

    const id = obj.id;
    const payload = toDatabaseRow(store, { ...obj });
    delete payload.id;

    const { data, error } = await supabaseClient
        .from(store)
        .update(payload)
        .eq('id', id)
        .eq('business_id', currentBusinessId)
        .select()
        .single();

    if (error) throw error;

    return fromDatabaseRow(store, data);
}

function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));
}

function money(n) {
    return '₹' + Number(n || 0).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function num(n) {
    return Number(n || 0).toLocaleString('en-IN', {
        maximumFractionDigits: 2
    });
}

function fmtDate(d) {
    return d
        ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN')
        : '—';
}

function table(headers, rows) {
    if (!rows.length) return '<div class="empty">No entries yet.</div>';

    return '<div class="table-wrap"><table><thead><tr>' +
        headers.map(x => '<th>' + x + '</th>').join('') +
        '</tr></thead><tbody>' + rows.join('') +
        '</tbody></table></div>';
}

function metric(label, value, desc = '') {
    return `<div class="card">
        <div class="muted">${label}</div>
        <div class="metric">${value}</div>
        <div class="muted">${desc}</div>
    </div>`;
}
async function refresh() {
    const [p, e, b, s] = await Promise.all(
        ['purchases', 'expenses', 'batches', 'sales'].map(all)
    );

    const mats = {};
    p.forEach(x => {
        let k = x.name.toLowerCase();
        mats[k] ??= { name: x.name, qty: 0, cost: 0 };
        mats[k].qty += x.qty;
        mats[k].cost += x.cost;
    });

    const consumed = {};
    b.forEach(x =>
        (x.ingredients || []).forEach(i => {
            let k = i.name.toLowerCase();
            consumed[k] = (consumed[k] || 0) + i.qty;
        })
    );

    const lowLimit = Number(
        localStorage.getItem('lowStockLimit') || 200
    );

    const lowStockList = [];

    const materialRows = Object.values(mats).map(m => {
        let used = consumed[m.name.toLowerCase()] || 0;
        let bal = m.qty - used;
        let rate = m.qty ? m.cost / m.qty : 0;

        if (bal < lowLimit) {
            lowStockList.push(`${m.name}: ${num(bal)} g/ml`);
        }

        return `<tr>
<td>${esc(m.name)}</td>
<td>${num(m.qty)}</td>
<td>${num(used)}</td>
<td>${num(bal)}</td>
<td>${money(rate)} / unit</td>
<td>${money(Math.max(0, bal) * rate)}</td>
</tr>`;
    });

    $('#materialTable').innerHTML = table(
        [
            'Material',
            'Purchased (grams or ml)',
            'Used (grams or ml)',
            'Balance (grams or ml)',
            'Avg cost/unit',
            'Stock value'
        ],
        materialRows
    );

    if (lowStockList.length) {
        $('#materialTable').innerHTML += `
        <div class="notice" style="margin-top:15px">
            ⚠ <strong>Low Stock Alert</strong><br>
            ${lowStockList.join('<br>')}
        </div>
        `;
    }

    // Date-wise purchase summary
    const dateTotals = {};

    p.forEach(x => {
        const date = x.date;
        dateTotals[date] =
            (dateTotals[date] || 0) + Number(x.cost || 0);
    });

    const sortedDates = Object.keys(dateTotals).sort(
        (a, b) => b.localeCompare(a)
    );

    const dateRows = sortedDates.map(date => `
<tr>
<td>${fmtDate(date)}</td>
<td><strong>${money(dateTotals[date])}</strong></td>
</tr>
`);

    const grandTotal = Object.values(dateTotals).reduce(
        (total, amount) => total + amount,
        0
    );

    dateRows.push(`
<tr>
<td><strong>Grand Total</strong></td>
<td><strong>${money(grandTotal)}</strong></td>
</tr>
`);

    $('#materialTable').innerHTML += `
<div style="margin-top:25px">
    <h3>Date-wise Purchase Summary</h3>
    ${table(['Purchase Date', 'Total Purchase Amount'], dateRows)}
</div>
`;

    const purchaseRows = p.slice()
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(x => `
<tr>
<td>${fmtDate(x.date)}</td>
<td>${esc(x.name)}</td>
<td>${num(x.qty)} g/ml</td>
<td>${money(x.cost)}</td>
<td>${esc(x.note)}</td>
<td>
<button onclick="editPurchase(${x.id})">Edit</button>
<button class="danger" onclick="deletePurchase(${x.id})">Delete</button>
</td>
</tr>
`);

    $('#purchaseTable').innerHTML = table(
        ['Date', 'Material', 'Quantity', 'Cost', 'Supplier / Note', 'Actions'],
        purchaseRows
    );

    $('#expenseTable').innerHTML = table(
        ['Date', 'Expense', 'Amount', 'Note', 'Actions'],
        e.slice()
            .sort((a, b) => b.date.localeCompare(a.date))
            .map(x => `
<tr>
<td>${fmtDate(x.date)}</td>
<td>${esc(x.name)}</td>
<td>${money(x.amount)}</td>
<td>${esc(x.note)}</td>
<td>
<button onclick="editExpense(${x.id})">Edit</button>
<button class="danger" onclick="deleteExpense(${x.id})">Delete</button>
</td>
</tr>
`)
    );

    const prod = { Thekua: 0, Khasta: 0 };
    const sold = { Thekua: 0, Khasta: 0 };
    const prodPieces = { Thekua: 0, Khasta: 0 };
    const soldPieces = { Thekua: 0, Khasta: 0 };

    const revenue = s.reduce(
        (a, x) => a + Number(x.revenue || 0),
        0
    );

    b.forEach(x => {
        prod[x.product] =
            (prod[x.product] || 0) + x.output;

        prodPieces[x.product] =
            (prodPieces[x.product] || 0) + (x.pieces || 0);
    });

    s.forEach(x => {
        if (x.saleType === 'pieces') {
            soldPieces[x.product] =
                (soldPieces[x.product] || 0) + x.qty;
        } else {
            sold[x.product] =
                (sold[x.product] || 0) + x.qty;
        }
    });

    const batchRows = b.slice()
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(x => `
<tr>
<td>${fmtDate(x.date)}</td>
<td>${esc(x.product)}</td>
<td>${num(x.output)} g</td>
<td>${num(x.pieces || 0)}</td>
<td>${num(x.minutes)} min</td>
<td>${money(x.totalCost)}</td>
<td>${money(x.totalCost / (x.output || 1) * 1000)} / kg</td>
</tr>
`);

    $('#batchTable').innerHTML = table(
        ['Date', 'Product', 'Output', 'Pieces', 'Time', 'Batch cost', 'Cost/kg'],
        batchRows
    );

    const saleRows = s.slice()
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(x => `
<tr>
<td>${fmtDate(x.date)}</td>
<td>${esc(x.product)}</td>
<td>${num(x.qty)}</td>
<td>${esc(x.saleType || 'grams')}</td>
<td>${money(x.revenue)}</td>
<td>${esc(x.channel)}</td>
<td>
<button onclick="editSale(${x.id})">Edit</button>
<button class="danger" onclick="deleteSale(${x.id})">Delete</button>
</td>
</tr>
`);

    $('#saleTable').innerHTML = table(
        ['Date', 'Product', 'Quantity', 'Unit', 'Revenue', 'Channel', 'Actions'],
        saleRows
    );
        const totalBatchCost = b.reduce(
        (a, x) => a + Number(x.totalCost || 0),
        0
    );

    const otherExp = e.reduce(
        (a, x) => a + Number(x.amount || 0),
        0
    );

    // Estimated cost per gram and per piece.
    const unitCost = {};

    for (const product of ['Thekua', 'Khasta']) {
        const productBatches = b.filter(x => x.product === product);

        const grams = productBatches.reduce(
            (a, x) => a + Number(x.output || 0),
            0
        );

        const pieces = productBatches.reduce(
            (a, x) => a + Number(x.pieces || 0),
            0
        );

        const cost = productBatches.reduce(
            (a, x) => a + Number(x.totalCost || 0),
            0
        );

        unitCost[product] = {
            grams: grams ? cost / grams : 0,
            pieces: pieces ? cost / pieces : 0
        };
    }

    const cogs = s.reduce((a, x) => {
        const type = x.saleType === 'pieces' ? 'pieces' : 'grams';
        return a + Number(x.qty || 0) *
            (unitCost[x.product]?.[type] || 0);
    }, 0);

    const gross = revenue - cogs;
    const net = gross - otherExp;

    $('#metrics').innerHTML =
        metric('Recorded sales', money(revenue), 'All recorded sales') +
        metric('Production batches', b.length, 'Total batches') +
        metric(
            'Finished stock',
            num(
                Object.values(prod).reduce((a, x) => a + x, 0) -
                Object.values(sold).reduce((a, x) => a + x, 0)
            ) + ' g',
            'Estimated remaining'
        ) +
        metric(
            'Estimated net result',
            money(net),
            'Revenue − estimated sold cost − other expenses'
        );

    $('#recent').innerHTML = table(['Type', 'Date', 'Details'], [
        ...b.slice(-3).reverse().map(x =>
            `<tr><td>Production</td><td>${fmtDate(x.date)}</td><td>${esc(x.product)} · ${num(x.output)} g</td></tr>`
        ),
        ...s.slice(-3).reverse().map(x =>
            `<tr><td>Sale</td><td>${fmtDate(x.date)}</td><td>${esc(x.product)} · ${num(x.qty)} g · ${money(x.revenue)}</td></tr>`
        )
    ].slice(0, 6));

    $('#reportMetrics').innerHTML =
        metric('Sales revenue', money(revenue)) +
        metric('Estimated cost of goods sold', money(cogs)) +
        metric('Gross profit', money(gross)) +
        metric('Other expenses', money(otherExp)) +
        metric('Estimated net profit', money(net), 'Before any unrecorded costs');

    $('#finishedTable').innerHTML = table(
        [
            'Product',
            'Produced (g)',
            'Sold (g)',
            'Balance (g)',
            'Produced (pcs)',
            'Sold (pcs)',
            'Balance (pcs)'
        ],
        ['Thekua', 'Khasta'].map(product => `
<tr>
<td>${product}</td>
<td>${num(prod[product] || 0)}</td>
<td>${num(sold[product] || 0)}</td>
<td>${num((prod[product] || 0) - (sold[product] || 0))}</td>
<td>${num(prodPieces[product] || 0)}</td>
<td>${num(soldPieces[product] || 0)}</td>
<td>${num((prodPieces[product] || 0) - (soldPieces[product] || 0))}</td>
</tr>
`)
    );

    const ageRows = b.map(x => {
        const soldProduct = s
            .filter(y => y.product === x.product && y.date >= x.date)
            .reduce((a, y) => a + y.qty, 0);

        const remaining = Math.max(0, x.output - soldProduct);

        const age = Math.floor(
            (new Date(today()) - new Date(x.date + 'T00:00:00')) /
            86400000
        );

        return `<tr>
<td>${fmtDate(x.date)}</td>
<td>${esc(x.product)}</td>
<td>${num(x.output)} g</td>
<td>${num(remaining)} g*</td>
<td>${age} days</td>
</tr>`;
    });

    $('#ageTable').innerHTML = table(
        ['Batch date', 'Product', 'Output', 'Estimated remaining', 'Age'],
        ageRows
    );

    $('#profitTable').innerHTML = table(['Metric', 'Amount'], [
        `<tr><td>Sales revenue</td><td>${money(revenue)}</td></tr>`,
        `<tr><td>Estimated COGS (average batch cost)</td><td>${money(cogs)}</td></tr>`,
        `<tr><td>Gross profit</td><td>${money(gross)}</td></tr>`,
        `<tr><td>Other expenses recorded</td><td>${money(otherExp)}</td></tr>`,
        `<tr><td><strong>Estimated net profit</strong></td><td><strong>${money(net)}</strong></td></tr>`
   ]);

if (
    document.getElementById('salesChart') &&
    document.getElementById('expenseChart') &&
    document.getElementById('profitChart')
) {
    try {
    drawCharts(s, e);
} catch(err) {
    console.error('Chart Error:', err);
}
}
}
function addIngredientRow() {
    const div = document.createElement('div');
    div.className = 'ingredient-row';

    div.innerHTML = `
        <select class="ingName" required>
            <option value="">Choose material</option>
        </select>
        <input class="ingQty" type="number" min="0.001"
            step="any" placeholder="Qty (g/ml)" required>
        <input class="ingNote" placeholder="Note (optional)">
        <button type="button" class="danger removeIng">×</button>
    `;

    $('#ingredients').append(div);
    loadMaterialOptions(div.querySelector('select'));

    div.querySelector('.removeIng').onclick = () => div.remove();
}
function drawCharts(sales, expenses) {
const salesCanvas = document.getElementById('salesChart');
const expenseCanvas = document.getElementById('expenseChart');
const profitCanvas = document.getElementById('profitChart');

if (!salesCanvas || !expenseCanvas || !profitCanvas) {
    console.log('Chart canvas not found');
    return;
}
    const salesByDate = {};
    const expenseByDate = {};

    sales.forEach(x => {
        salesByDate[x.date] =
            (salesByDate[x.date] || 0) + Number(x.revenue || 0);
    });

    expenses.forEach(x => {
        expenseByDate[x.date] =
            (expenseByDate[x.date] || 0) + Number(x.amount || 0);
    });

    const labels = [
        ...new Set([
            ...Object.keys(salesByDate),
            ...Object.keys(expenseByDate)
        ])
    ].sort();

    const salesData = labels.map(d => salesByDate[d] || 0);
    const expenseData = labels.map(d => expenseByDate[d] || 0);
    const profitData = labels.map(d =>
        (salesByDate[d] || 0) - (expenseByDate[d] || 0)
    );

Chart.getChart("salesChart")?.destroy();
Chart.getChart("expenseChart")?.destroy();
Chart.getChart("profitChart")?.destroy();

   salesChart = new Chart(
 salesCanvas,
        {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Revenue',
                    data: salesData,
                    borderColor: '#2457c5',
                    backgroundColor: 'rgba(36,87,197,0.2)',
                    fill: true
                }]
            }
        }
    );

  expenseChart = new Chart(
 expenseCanvas,
        {
            type: 'bar',
            data: {
                labels,
                datasets: [{
                    label: 'Expenses',
                    data: expenseData,
                    backgroundColor: '#b42318'
                }]
            }
        }
    );

   profitChart = new Chart(
 profitCanvas,
        {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Profit',
                    data: profitData,
                    borderColor: '#087443',
                    backgroundColor: 'rgba(8,116,67,0.2)',
                    fill: true
                }]
            }
        }
    );
}


async function loadMaterialOptions(sel) {
    const [p, b] = await Promise.all([
        all('purchases'),
        all('batches')
    ]);

    console.log("Purchases Data:", p);

    const mats = {};

    p.forEach(x => {
        const k = x.name.toLowerCase();

        mats[k] ??= {
            name: x.name,
            qty: 0
        };

        mats[k].qty += Number(x.qty || 0);
    });

    const consumed = {};

    b.forEach(batch =>
        (batch.ingredients || []).forEach(i => {
            const k = i.name.toLowerCase();

            consumed[k] =
                (consumed[k] || 0) + Number(i.qty || 0);
        })
    );

    const availableMaterials = Object.values(mats).filter(m =>
        m.qty - (consumed[m.name.toLowerCase()] || 0) > 0
    );

    sel.innerHTML =
        '<option value="">Choose material</option>' +
        availableMaterials.map(m =>
            `<option value="${m.name}">${m.name}</option>`
        ).join('');
}

function formObj(form) {
    return Object.fromEntries(new FormData(form).entries());
}

$('#nav').addEventListener('click', e => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;

    document.querySelectorAll('nav button').forEach(x =>
        x.classList.toggle('active', x === btn)
    );

    document.querySelectorAll('.tab').forEach(x =>
        x.classList.toggle('active', x.id === btn.dataset.tab)
    );
});

$('#purchaseForm').date.value = today();
$('#expenseForm').date.value = today();
$('#batchForm').date.value = today();
$('#saleForm').date.value = today();

document.getElementById('saleType').addEventListener('change', function () {
    document.getElementById('qtyLabel').textContent =
        this.value === 'pieces'
            ? 'Pieces Sold'
            : 'Quantity sold (grams)';
});

let editingPurchaseId = null;
$('#purchaseForm').onsubmit = async e => {
    e.preventDefault();

    const x = formObj(e.target);

    const purchaseData = {
        name: x.name.trim(),
        qty: Number(x.qty),
        cost: Number(x.cost),
        date: x.date,
        note: x.note
    };

    if (editingPurchaseId !== null) {
        await update('purchases', {
            ...purchaseData,
            id: editingPurchaseId
        });

        alert('Purchase updated successfully!');
    } else {
        await addSupabase('purchases', purchaseData);
        alert('Purchase saved successfully!');
    }

    editingPurchaseId = null;

    e.target.reset();
    e.target.date.value = today();

    $('#savePurchaseBtn').textContent = 'Save purchase';
    $('#cancelPurchase').hidden = true;

    await refresh();

    document.querySelectorAll('.ingName')
        .forEach(sel => loadMaterialOptions(sel));
};

// Edit Purchase
window.editPurchase = async function (id) {
    const purchases = await all('purchases');
    const purchase = purchases.find(x => x.id === Number(id));

    if (!purchase) {
        alert('Purchase not found!');
        return;
    }

    const form = $('#purchaseForm');

    form.name.value = purchase.name;
    form.qty.value = purchase.qty;
    form.cost.value = purchase.cost;
    form.date.value = purchase.date;
    form.note.value = purchase.note || '';

    editingPurchaseId = purchase.id;

    $('#savePurchaseBtn').textContent = 'Update purchase';
    $('#cancelPurchase').hidden = false;
};

// Delete Purchase
window.deletePurchase = async function (id) {
    const purchases = await all('purchases');
    const purchase = purchases.find(x => x.id === Number(id));

    if (!purchase) {
        alert('Purchase not found.');
        return;
    }

    const batches = await all('batches');
    let totalUsed = 0;

    batches.forEach(batch => {
        (batch.ingredients || []).forEach(ing => {
            if (
                ing.name.toLowerCase() ===
                purchase.name.toLowerCase()
            ) {
                totalUsed += Number(ing.qty || 0);
            }
        });
    });

    const totalPurchased = purchases
        .filter(p =>
            p.name.toLowerCase() === purchase.name.toLowerCase()
        )
        .reduce((sum, p) => sum + Number(p.qty || 0), 0);

    const remainingAfterDelete =
        totalPurchased - purchase.qty - totalUsed;

    if (remainingAfterDelete < 0) {
        alert(
            `Cannot delete this purchase.\n\n` +
            `${purchase.name} has already been used in production.\n\n` +
            `Used: ${num(totalUsed)} g/ml\n` +
            `Stock would become negative.`
        );
        return;
    }

    if (!confirm('Are you sure you want to delete this purchase?')) {
        return;
    }

    const { data, error } = await supabaseClient
        .from('purchases')
        .delete()
        .eq('id', id)
        .eq('business_id', currentBusinessId)
        .select();

    console.log('DELETE RESULT', data);
    console.log('DELETE ERROR', error);

    if (error) {
        console.error(error);
        alert('Unable to delete purchase.');
        return;
    }

    await refresh();
    alert('Purchase deleted successfully!');
};

// Cancel Purchase Edit
$('#cancelPurchase').onclick = () => {
    editingPurchaseId = null;

    $('#purchaseForm').reset();
    $('#purchaseForm').date.value = today();

    $('#savePurchaseBtn').textContent = 'Save purchase';
    $('#cancelPurchase').hidden = true;
};

let editingExpenseId = null;

$('#expenseForm').onsubmit = async e => {
    e.preventDefault();

    const x = formObj(e.target);

    const expenseData = {
        name: x.name.trim(),
        amount: Number(x.amount),
        date: x.date,
        note: x.note
    };

    if (editingExpenseId !== null) {
        await update('expenses', {
            ...expenseData,
            id: editingExpenseId
        });

        alert('Expense updated successfully!');
    } else {
        await addSupabase('expenses', expenseData);
        alert('Expense saved successfully!');
    }

    editingExpenseId = null;

    e.target.reset();
    e.target.date.value = today();

    $('#saveExpenseBtn').textContent = 'Save expense';
    $('#cancelExpense').hidden = true;

    await refresh();
};

// Edit Expense
window.editExpense = async function (id) {
    const expenses = await all('expenses');
    const expense = expenses.find(x => x.id === Number(id));

    if (!expense) {
        alert('Expense not found!');
        return;
    }

    const form = $('#expenseForm');

    form.name.value = expense.name;
    form.amount.value = expense.amount;
    form.date.value = expense.date;
    form.note.value = expense.note || '';

    editingExpenseId = expense.id;

    $('#saveExpenseBtn').textContent = 'Update expense';
    $('#cancelExpense').hidden = false;
};

// Delete Expense
window.deleteExpense = async function (id) {
    if (!confirm('Are you sure you want to delete this expense?')) {
        return;
    }

    const { error } = await supabaseClient
        .from('expenses')
        .delete()
        .eq('id', Number(id))
        .eq('business_id', currentBusinessId);

    if (error) {
        console.error(error);
        alert('Unable to delete expense: ' + error.message);
        return;
    }

    await refresh();
    alert('Expense deleted successfully!');
};

// Cancel Expense Edit
$('#cancelExpense').onclick = () => {
    editingExpenseId = null;

    $('#expenseForm').reset();
    $('#expenseForm').date.value = today();

    $('#saveExpenseBtn').textContent = 'Save expense';
    $('#cancelExpense').hidden = true;
};
// Delete Sale
window.deleteSale = async function (id) {
    const sales = await all('sales');
    const sale = sales.find(x => String(x.id) === String(id));

    if (!sale) {
        alert('Sale not found.');
        return;
    }

    const description =
        `Product: ${sale.product}\nQuantity: ${num(sale.qty)} ${sale.saleType === 'pieces' ? 'pieces' : 'grams'}`;

    if (!confirm(description + '\n\nDo you want to delete this sale?')) {
        return;
    }

    const { error } = await supabaseClient
        .from('sales')
        .delete()
        .eq('id', id)
        .eq('business_id', currentBusinessId);

    if (error) {
        console.error(error);
        alert('Unable to delete sale: ' + error.message);
        return;
    }

    await refresh();
    alert('Sale deleted successfully!');
};

$('#addIngredient').onclick = addIngredientRow;

$('#batchForm').onsubmit = async e => {
    e.preventDefault();

    const x = formObj(e.target);

    const ingredients = [
        ...document.querySelectorAll('.ingredient-row')
    ].map(r => ({
        name: r.querySelector('.ingName').value,
        qty: +r.querySelector('.ingQty').value
    })).filter(i => i.name && i.qty > 0);

    if (!ingredients.length) {
        alert('Add at least one ingredient.');
        return;
    }

    const p = await all('purchases');
    const b = await all('batches');

    const consumed = {};

    b.forEach(z =>
        (z.ingredients || []).forEach(i => {
            consumed[i.name.toLowerCase()] =
                (consumed[i.name.toLowerCase()] || 0) + i.qty;
        })
    );

    for (const i of ingredients) {
        const bought = p
            .filter(z =>
                z.name.toLowerCase() === i.name.toLowerCase()
            )
            .reduce((a, z) => a + z.qty, 0);

        const used = consumed[i.name.toLowerCase()] || 0;
        const available = bought - used;

        if (i.qty > available) {
            alert(
                `${i.name} stock insufficient.\n\n` +
                `Available: ${num(available)} g/ml\n` +
                `Requested: ${num(i.qty)} g/ml`
            );
            return;
        }
    }

    let ingredientCost = 0;

    for (const i of ingredients) {
        const pp = p.filter(
            z => z.name.toLowerCase() === i.name.toLowerCase()
        );

        const q = pp.reduce((a, z) => a + z.qty, 0);
        const c = pp.reduce((a, z) => a + z.cost, 0);

        ingredientCost += i.qty * (q ? c / q : 0);
    }

    const ownerCost = (+x.minutes / 60) * (+x.ownerRate);
    const totalCost = ingredientCost + ownerCost + (+x.paidLabour);

    await addSupabase('batches', {
        product: x.product,
        date: x.date,
        output: +x.output,
        pieces: +x.pieces || 0,
        minutes: +x.minutes,
        ownerRate: +x.ownerRate,
        paidLabour: +x.paidLabour,
        ingredients,
        totalCost,
        ingredientCost,
        ownerCost,
        note: x.note || ''
    });

    e.target.reset();
    e.target.date.value = today();

    $('#ingredients').innerHTML = '';
    addIngredientRow();

    await refresh();

    alert(`Batch saved. Estimated batch cost: ${money(totalCost)}`);
};

let editingSaleId = null;

// Edit Sale
window.editSale = async function (id) {
    const sales = await all('sales');

    const sale = sales.find(x => x.id === Number(id));

    if (!sale) {
        alert('Sale not found!');
        return;
    }

    const form = $('#saleForm');

    form.product.value = sale.product;
    form.saleType.value = sale.saleType || 'grams';
    form.date.value = sale.date;
    form.qty.value = sale.qty;
    form.revenue.value = sale.revenue;
    form.channel.value = sale.channel || '';
    form.note.value = sale.note || '';

    document.getElementById('qtyLabel').textContent =
        sale.saleType === 'pieces'
            ? 'Pieces Sold'
            : 'Quantity sold (grams)';

    editingSaleId = sale.id;

    document.getElementById('saveSaleBtn').textContent = 'Update Sale';
    document.getElementById('cancelSale').hidden = false;
};

// Save / Update Sale
$('#saleForm').onsubmit = async e => {
    e.preventDefault();

    const x = formObj(e.target);

    const b = await all('batches');
    const s = await all('sales');

    const isPiecesSale = x.saleType === 'pieces';

    const produced = b
        .filter(z => z.product === x.product)
        .reduce(
            (a, z) =>
                a + Number(isPiecesSale ? (z.pieces || 0) : (z.output || 0)),
            0
        );

    const already = s
        .filter(z =>
            z.product === x.product &&
            String(z.id) !== String(editingSaleId)
        )
        .filter(z =>
            (z.saleType || 'grams') ===
            (isPiecesSale ? 'pieces' : 'grams')
        )
        .reduce((a, z) => a + Number(z.qty || 0), 0);

    const requestedQty = Number(x.qty || 0);

    if (!(requestedQty > 0) || requestedQty + already > produced) {
        alert(
            `Insufficient ${isPiecesSale ? 'piece' : 'gram'} stock.\n` +
            `Available: ${num(Math.max(0, produced - already))}\n` +
            `Requested: ${num(requestedQty)}`
        );
        return;
    }

    const saleData = {
        product: x.product,
        saleType: x.saleType,
        date: x.date,
        qty: +x.qty,
        revenue: +x.revenue,
        channel: x.channel,
        note: x.note
    };

    if (editingSaleId !== null) {
        await update('sales', {
            ...saleData,
            id: editingSaleId
        });

        alert('Sale updated successfully!');
    } else {
        await addSupabase('sales', saleData);
        alert('Sale saved successfully!');
    }

    editingSaleId = null;

    e.target.reset();
    e.target.date.value = today();

    $('#saleForm button[type="submit"]').textContent = 'Save sale';

    await refresh();
};

// Cancel Sale Edit
$('#cancelSale').onclick = () => {
    editingSaleId = null;

    $('#saleForm').reset();
    $('#saleForm').date.value = today();

    document.getElementById('saleType').value = 'grams';

    document.getElementById('qtyLabel').textContent =
        'Quantity sold (grams)';

    document.getElementById('saveSaleBtn').textContent = 'Save sale';

    $('#cancelSale').hidden = true;
};

// Backup and Restore
function download(name, content, type) {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');

    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();

    URL.revokeObjectURL(a.href);
}

$('#backupBtn').onclick = async () => {
    const data = {
        app: 'Home Food Business Manager',
        version: 1,
        exportedAt: new Date().toISOString()
    };

    for (const n of ['purchases', 'expenses', 'batches', 'sales']) {
        data[n] = await all(n);
    }

    download(
        'business-backup-' + today() + '.json',
        JSON.stringify(data, null, 2),
        'application/json'
    );
};

$('#restoreBtn').onclick = () => $('#restoreFile').click();

$('#restoreFile').onchange = async e => {
    const file = e.target.files[0];

    if (!file) return;

    try {
        const backup = JSON.parse(await file.text());
        const stores = ['purchases', 'expenses', 'batches', 'sales'];

        if (!stores.every(name => Array.isArray(backup[name]))) {
            throw new Error('Invalid backup file.');
        }

        if (!confirm('This will replace all current business data. Continue?')) {
            return;
        }

        for (const store of stores) {
            const { error: deleteError } = await supabaseClient
                .from(store)
                .delete()
                .eq('business_id', currentBusinessId);

            if (deleteError) throw deleteError;

            const rows = backup[store].map(row => {
                const copy = { ...row };

                delete copy.id;
                delete copy.created_at;

                copy.owner_id = currentUser.id;
                copy.business_id = currentBusinessId;

                return toDatabaseRow(store, copy);
            });

            if (rows.length) {
                const { error: insertError } = await supabaseClient
                    .from(store)
                    .insert(rows);

                if (insertError) throw insertError;
            }
        }

        await refresh();
        alert('Backup restored successfully.');

    } catch (err) {
        console.error('RESTORE ERROR:', err);

        alert(
            'Could not restore backup: ' + err.message +
            '\nIf restore stopped midway, restore the backup again after checking your connection.'
        );

    } finally {
        e.target.value = '';
    }
};

// CSV Export
function csv(rows) {
    return rows.map(r =>
        r.map(v =>
            '"' + String(v ?? '').replace(/"/g, '""') + '"'
        ).join(',')
    ).join('\n');
}

async function exportCSV(store, fields, file) {
    const rows = await all(store);

    download(
        file,
        csv([fields, ...rows.map(x => fields.map(f => x[f]))]),
        'text/csv;charset=utf-8'
    );
}

$('#exportPurchases').onclick = () =>
    exportCSV(
        'purchases',
        ['date', 'name', 'qty', 'cost', 'note'],
        'purchases.csv'
    );

$('#exportBatches').onclick = () =>
    exportCSV(
        'batches',
        ['date', 'product', 'output', 'minutes', 'ingredientCost', 'ownerCost', 'paidLabour', 'totalCost', 'note'],
        'batches.csv'
    );

$('#exportSales').onclick = () =>
    exportCSV(
        'sales',
        ['date', 'product', 'qty', 'revenue', 'channel', 'note'],
        'sales.csv'
    );

// Clear all business data
$('#clearData').onclick = async () => {
    if (!confirm('Delete ALL business data? This cannot be undone.')) {
        return;
    }

    try {
        for (const store of ['sales', 'batches', 'expenses', 'purchases']) {
            const { error } = await supabaseClient
                .from(store)
                .delete()
                .eq('business_id', currentBusinessId);

            if (error) throw error;
        }

        await refresh();

        alert('All business data deleted successfully.');

    } catch (error) {
        console.error(error);
        alert('Delete failed: ' + error.message);
    }
};

// Local database initialization will be handled after login.