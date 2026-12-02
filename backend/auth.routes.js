const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('./db');
const { emailError, normalizeEmail, isValidEmail, EMAIL_MESSAGE } = require('./email.util');
require('dotenv').config();

// 1. Đăng ký tài khoản (POST /api/auth/register)
router.post('/register', async (req, res) => {
    const { full_name, password } = req.body;
    const email = normalizeEmail(req.body.email);

    if (!full_name || !email || !password) {
        return res.status(400).json({ message: 'Vui lòng điền đủ họ tên, email và mật khẩu!' });
    }

    const emailErr = emailError(email);
    if (emailErr) return res.status(400).json({ message: emailErr });

    if (String(password).length < 6) {
        return res.status(400).json({ message: 'Mật khẩu phải có ít nhất 6 ký tự!' });
    }

    try {
        const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
        if (existing.length > 0) {
            return res.status(400).json({ message: 'Email này đã được sử dụng!' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        await pool.query(
            'INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)',
            [full_name, email, hashedPassword, 'user']
        );

        return res.status(201).json({ message: 'Đăng ký tài khoản thành công!' });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Lỗi máy chủ nội bộ!' });
    }
});

// 2. Đăng nhập hệ thống (POST /api/auth/login)
router.post('/login', async (req, res) => {
    const { password } = req.body;
    const email = normalizeEmail(req.body.email);

    if (!email || !password) {
        return res.status(400).json({ message: 'Vui lòng nhập email và mật khẩu!' });
    }
    if (!isValidEmail(email)) {
        return res.status(400).json({ message: EMAIL_MESSAGE });
    }

    try {
        const [users] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
        if (users.length === 0) {
            return res.status(401).json({ message: 'Email hoặc mật khẩu không chính xác!' });
        }

        const user = users[0];
        const match = await bcrypt.compare(password, user.password_hash);
        if (!match) {
            return res.status(401).json({ message: 'Email hoặc mật khẩu không chính xác!' });
        }

        const token = jwt.sign(
            { id: user.id, email: user.email, role: user.role },
            process.env.JWT_SECRET || 'secret_key',
            { expiresIn: '1d' }
        );

        return res.status(200).json({
            token,
            user: {
                id: user.id,
                full_name: user.full_name,
                email: user.email,
                role: user.role
            }
        });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Lỗi máy chủ nội bộ!' });
    }
});

module.exports = router;