import 'dotenv/config';
import dns from 'node:dns';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import Admin from '../models/Admin.js';

// Some local resolvers don't support the SRV lookups mongodb+srv:// needs.
dns.setServers(['8.8.8.8', '1.1.1.1']);

await mongoose.connect(process.env.MONGO_URI);

const NEW_PASSWORD = 'Secure#114';

const admin = await Admin.findOne({ username: 'admin' });
if (admin) {
  admin.password = NEW_PASSWORD;
  await admin.save();
  const verified = await bcrypt.compare(NEW_PASSWORD, admin.password);
  console.log('Admin password updated. Verified match:', verified);
} else {
  console.log('Admin not found!');
}

await mongoose.disconnect();