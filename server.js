const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const { askAI } = require("./services/aiservices");

const sequelize = require("./connection/dbconnection");
const User = require("./models/users");
const Expense = require("./models/expense");
const Order = require("./models/orders");

const { createOrder } = require("./services/cashfreeservices");

const app = express();
app.use(cors());
app.use(express.json());

/* ================= RELATIONSHIPS ================= */
User.hasMany(Expense);
Expense.belongsTo(User);

User.hasMany(Order);
Order.belongsTo(User);

/* ================= DB SYNC ================= */
sequelize.sync()
    .then(() => console.log("Database synced"))
    .catch(err => console.log("DB Sync Error:", err));

/* ================= SIGNUP ================= */
app.post("/signup", async (req, res) => {
    const { name, email, password } = req.body;

    const exists = await User.findOne({ where: { email } });
    if (exists) return res.status(409).json("User already exists");

    const hash = await bcrypt.hash(password, 10);

    await User.create({
        name,
        email,
        password: hash,
        isPremium: false,
        totalExpense: 0
    });

    res.json("Signup successful");
});

/* ================= LOGIN ================= */
app.post("/login", async (req, res) => {
    const { email, password } = req.body;

    const user = await User.findOne({ where: { email } });
    if (!user) return res.status(404).json("User not found");

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json("Wrong password");

    res.json({
        email: user.email,
        isPremium: user.isPremium
    });
});

/* ================= USER STATUS (IMPORTANT) ================= */
app.get("/user/status/:email", async (req, res) => {
    const user = await User.findOne({
        where: { email: req.params.email }
    });

    res.json({ isPremium: user ? user.isPremium : false });
});

/* ================= ADD EXPENSE ================= */
app.post("/expense", async (req, res) => {
    const { email, amount, description, category } = req.body;

    const user = await User.findOne({ where: { email } });
    if (!user) return res.status(404).json("User not found");

    await Expense.create({
        amount,
        description,
        category,
        UserId: user.id
    });

    // optimized total
    user.totalExpense += Number(amount);
    await user.save();

    res.json("Expense added");
});

/* ================= GET USER EXPENSES ================= */
app.get("/expense/:email", async (req, res) => {
    const user = await User.findOne({
        where: { email: req.params.email },
        include: Expense
    });

    res.json(user ? user.Expenses : []);
});

/* ================= DELETE EXPENSE ================= */
app.delete("/expense/:email/:index", async (req, res) => {
    const user = await User.findOne({
        where: { email: req.params.email },
        include: Expense
    });

    if (!user) return res.status(404).json("User not found");

    const expense = user.Expenses[req.params.index];
    if (!expense) return res.status(404).json("Expense not found");

    user.totalExpense -= Number(expense.amount);
    await user.save();

    await expense.destroy();
    res.json("Deleted");
});

/* ================= CREATE CASHFREE ORDER ================= */
app.post("/create-order", async (req, res) => {
    const { email } = req.body;

    const user = await User.findOne({ where: { email } });
    if (!user) return res.status(404).json("User not found");

    const data = await createOrder(email);

    await Order.create({
        orderId: data.order_id,
        status: "PENDING",
        UserId: user.id
    });

    res.json(data);
});

/* ================= PAYMENT SUCCESS ================= */
app.get("/payment-success", async (req, res) => {
    const orderId = req.query.order_id;

    const order = await Order.findOne({ where: { orderId } });
    if (!order) return res.send("Invalid order");

    order.status = "SUCCESS";
    await order.save();

    const user = await User.findByPk(order.UserId);
    user.isPremium = true;
    await user.save();

    res.send(`
        <script>
            alert("Transaction successful");
            localStorage.setItem("isPremium", "true");
            window.location.href = "http://localhost:5500/expense.html";
        </script>
    `);
});

/* ================= PREMIUM LEADERBOARD ================= */
app.get("/premium/showleaderboard", async (req, res) => {
    const leaderboard = await User.findAll({
        attributes: ["name", "totalExpense"],
        order: [["name", "ASC"]]
    });

    res.json(leaderboard);
});

/* ================= AI ROUTE ================= */
app.post("/ai/ask", async (req, res) => {
    try {
        const { question } = req.body;
        if (!question) {
            return res.status(400).json({ error: "Question is required" });
        }

        const answer = await askAI(question);
        res.json({ answer });

    } catch (error) {
        console.error("AI Error:", error);
        res.status(500).json({ error: "AI failed" });
    }
});

/* ================= SERVER ================= */
app.listen(3000, () => {
    console.log("Server running on http://localhost:3000");
});
